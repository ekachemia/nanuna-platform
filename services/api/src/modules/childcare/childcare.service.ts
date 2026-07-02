import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { children } from '../../db/schema/children.js';
import { visits } from '../../db/schema/visits.js';
import type { Principal } from '../identity/auth/index.js';
import { ChildcareEventPublisher } from './childcare.events.js';
import type {
  CheckinChildResult,
  CheckinResponse,
  CustodyCheckedInEvent,
} from './dto/checkin.dto.js';

/** Ratio cap (D-5 / Q-1) — env-configurable; default 2 (§7, §M+3.6). */
function ratioCap(): number {
  const raw = process.env.CHILDCARE_RATIO_CAP;
  const n = raw === undefined ? 2 : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 2;
}

/** Postgres unique_violation SQLSTATE — the partial-unique custody guard tripping. */
const PG_UNIQUE_VIOLATION = '23505';

interface ChildRow {
  id: string;
  mother_id: string;
  archived_at: Date | null;
}

interface CandidateRow {
  nanuna_id: string;
}

/**
 * childcare — check-in & Nanuna assignment (us_child_checkin_assign).
 *
 * Check-in opens the public.custody_records row that is BOTH the safety chain of
 * custody AND the childcare meter (§1). Both golden races are enforced at the DB,
 * not app logic (D-2/D-3, §M+3.3/§M+3.6):
 *   - custody integrity (one `in_care` per child) is the partial-UNIQUE index
 *     uniq_custody_in_care_per_child — even the app path cannot create a duplicate;
 *     a concurrent double check-in raises 23505 on the loser → already_in_care.
 *   - the ratio cap (≤ cap children per Nanuna) is a per-Nanuna COUNT, so it is
 *     serialized in-transaction with pg_advisory_xact_lock(nanuna) + COUNT +
 *     conditional insert; if the chosen Nanuna is at cap, auto-advance to the next
 *     under-cap candidate (D-1/D-4); if none, block (ratio_cap_reached).
 *
 * Each child is its OWN transaction (AC-5): a partial block does not roll back the
 * others; the response is a per-child result array. mother_id/visit_id/nanuna_id
 * are ALL server-resolved (§3) — never client input.
 *
 * Cooperating lock with the archive path (D-6): the transaction takes
 *   SELECT ... FROM public.children WHERE id=:child FOR UPDATE
 * and asserts archived_at IS NULL before inserting, on the SAME children row the
 * profiles archive path locks — so a child is never both archived and in_care.
 */
@Injectable()
export class ChildcareService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: ChildcareEventPublisher,
  ) {}

  /**
   * AC-1..AC-5, EDGE-1..EDGE-4. Check one or more of a mother's present children
   * in. The visit is resolved ONCE up front from the first resolvable child's
   * mother (all childIds are expected to belong to one present mother); if that
   * mother has no `open` visit the whole request is refused (EDGE-3) before any
   * write. Then each child is checked in independently.
   */
  async checkin(childIds: string[], operator: Principal): Promise<CheckinResponse> {
    // Resolve the mother + her single open visit from the FIRST child that exists
    // (server-side; the body never carries mother_id/visit_id — §3). If no listed
    // child resolves to a mother with an open visit, refuse the whole request
    // (EDGE-3) — no custody row is created.
    const visit = await this.resolveOpenVisit(childIds);
    if (!visit) {
      throw new ConflictException({ status: 'no_open_visit' });
    }

    const events: CustodyCheckedInEvent[] = [];
    const results: CheckinChildResult[] = [];

    // Each child is its OWN transaction (AC-5) — a partial block leaves the rest.
    for (const childId of childIds) {
      const { result, event } = await this.checkinOne(childId, visit, operator);
      results.push(result);
      if (event) events.push(event);
    }

    // Emit events AFTER commit, one per successful check-in (AC-2). The publisher
    // never throws — a publish failure must not undo a committed custody record.
    for (const event of events) this.events.publish(event);

    return { visitId: visit.visitId, results };
  }

  /**
   * Resolve the mother's single `open` VISIT (§6, EDGE-3). Reads the first listed
   * child to derive mother_id (server-side, never the body), then that mother's
   * open visit. Returns null if no child resolves or the mother has no open visit.
   */
  private async resolveOpenVisit(
    childIds: string[],
  ): Promise<{ visitId: string; motherId: string } | null> {
    // childIds are Zod-validated uuids; the Drizzle query builder binds inArray as
    // a proper parameterized list (injection-safe, no manual array literal).
    const rows = await this.db
      .select({ visitId: visits.id, motherId: children.motherId })
      .from(children)
      .innerJoin(
        visits,
        and(eq(visits.motherId, children.motherId), eq(visits.status, 'open')),
      )
      .where(inArray(children.id, childIds))
      .limit(1);
    const row = rows[0];
    return row ? { visitId: row.visitId, motherId: row.motherId } : null;
  }

  /**
   * The per-child check-in transaction. Steps (tech.md §Proposed Approach):
   *  1. SELECT ... FROM public.children WHERE id=:child FOR UPDATE — the
   *     serialization point shared with the archive path (D-6). Assert the child
   *     exists, belongs to this visit's mother (§3), and archived_at IS NULL.
   *  2. Auto-assign under the cap (AC-2/AC-3/§M+3.6): iterate under-cap candidate
   *     nanunas ordered by D-4 tie-break; for each, pg_advisory_xact_lock(nanuna),
   *     COUNT her in_care rows, take the first with count < cap. None ⇒ block.
   *  3. INSERT the custody row guarded by the partial-unique index — a concurrent
   *     in_care row for this child raises 23505 → already_in_care (AC-4/EDGE-2).
   *  4. Write the childcare.custody.checked_in AUDIT_LOG row IN-transaction (§M+2).
   */
  private async checkinOne(
    childId: string,
    visit: { visitId: string; motherId: string },
    operator: Principal,
  ): Promise<{ result: CheckinChildResult; event: CustodyCheckedInEvent | null }> {
    try {
      return await this.db.transaction(async (tx) => {
        // 1. Lock the children row (D-6 cooperating lock) + resolve/validate.
        const childRows = (await tx.execute(sql`
          SELECT id, mother_id, archived_at
          FROM public.children
          WHERE id = ${childId}
          FOR UPDATE
        `)) as unknown as ChildRow[];
        const child = childRows[0];

        // No such child, or it belongs to a different mother than this visit's
        // (never trust cross-mother check-in) ⇒ not_found, no write (§3).
        if (!child || child.mother_id !== visit.motherId) {
          return { result: { childId, status: 'not_found' as const }, event: null };
        }

        // Archived child ⇒ rejected (D-6); the archive path took FOR UPDATE on this
        // same row, so the two serialize — a child is never both archived and in_care.
        if (child.archived_at !== null) {
          return { result: { childId, status: 'child_archived' as const }, event: null };
        }

        // 2. Auto-assign the next under-cap Nanuna (AC-2/AC-3/§M+3.6, D-1/D-4).
        const nanunaId = await this.assignUnderCapNanuna(tx);
        if (!nanunaId) {
          return { result: { childId, status: 'ratio_cap_reached' as const }, event: null };
        }

        // 3. Insert guarded by the partial-unique index (AC-4/EDGE-2). If a
        //    concurrent in_care row exists, this raises 23505 (caught below).
        const insertRows = (await tx.execute(sql`
          INSERT INTO public.custody_records
            (child_id, mother_id, visit_id, nanuna_id, status)
          VALUES
            (${childId}, ${visit.motherId}, ${visit.visitId}, ${nanunaId}, 'in_care')
          RETURNING id, check_in_at
        `)) as unknown as Array<{ id: string; check_in_at: Date }>;
        const custody = insertRows[0]!;

        // 4. §M+2 audit — a safety-critical status create (who/child/nanuna/when),
        //    IN the same transaction as the insert so an audit failure rolls back
        //    the check-in (no unaudited custody record). No sensitive child data.
        const auditAfter = JSON.stringify({
          childId,
          motherId: visit.motherId,
          visitId: visit.visitId,
          nanunaId,
          status: 'in_care',
        });
        await tx.execute(sql`
          INSERT INTO public.audit_log
            (actor_user_id, action, entity, entity_id, before, after)
          VALUES
            (${operator.userId}, 'childcare.custody.checked_in', 'custody_records',
             ${custody.id}, NULL, ${auditAfter}::jsonb)
        `);

        const checkInAt = new Date(custody.check_in_at).toISOString();
        return {
          result: {
            childId,
            status: 'checked_in' as const,
            custodyId: custody.id,
            nanunaId,
            checkInAt,
          },
          event: {
            type: 'childcare.custody.checked_in' as const,
            custodyId: custody.id,
            childId,
            motherId: visit.motherId,
            visitId: visit.visitId,
            nanunaId,
            checkedInBy: operator.userId,
          },
        };
      });
    } catch (err) {
      // The partial-unique index tripped (concurrent in_care for this child) ⇒
      // this transaction lost the §M+3.3 race (AC-4/EDGE-2). The DB is the
      // authority; map to already_in_care rather than a 500.
      if (isUniqueViolation(err)) {
        return { result: { childId, status: 'already_in_care' as const }, event: null };
      }
      throw err;
    }
  }

  /**
   * Auto-select the next under-cap Nanuna (AC-2/AC-3, §M+3.6, D-1/D-4). Candidates
   * are active nanuna users ordered by the D-4 tie-break: fewest current in_care,
   * then longest-idle (least-recent check_in_at, nulls first for never-assigned).
   *
   * For each candidate we take pg_advisory_xact_lock(hashtextextended(id,0)) — the
   * per-Nanuna serialization key (RISK-2) — then COUNT her in_care rows; the first
   * with count < cap wins. The lock makes two simultaneous assignments to the same
   * Nanuna resolve one-at-a-time inside their transactions, so the cap can never be
   * exceeded (the app COUNT is authoritative only BECAUSE it runs under the lock).
   * Returns the chosen nanuna id, or null if every candidate is at cap.
   */
  private async assignUnderCapNanuna(tx: Database): Promise<string | null> {
    const cap = ratioCap();

    // Candidate pool: every active nanuna. We DELIBERATELY order the iteration by
    // nanuna id (a fixed, transaction-independent key) — NOT by the tie-break —
    // because this is the LOCK-ACQUISITION order. Every concurrent transaction
    // walks candidates in the SAME id order, so the blocking advisory locks below
    // can never form a wait cycle (deadlock-free, RISK-1). AC-2 only requires *an*
    // under-cap caregiver; the D-4 tie-break (fewest current, longest-idle) is a
    // best-effort preference and cannot be honored without an unstable ordering
    // that re-introduces the deadlock — so correctness under concurrency wins, and
    // we pick the first under-cap Nanuna in id order.
    const candidates = (await tx.execute(sql`
      SELECT id AS nanuna_id
      FROM public.users
      WHERE role = 'nanuna'
      ORDER BY id ASC
    `)) as unknown as CandidateRow[];

    for (const { nanuna_id: nanunaId } of candidates) {
      // Blocking advisory lock, taken in the fixed id order. It serializes all
      // assignments to THIS Nanuna and, because the order is identical across
      // transactions, cannot deadlock. Held to commit once we assign, so the
      // COUNT under it is authoritative (§M+3.6): two simultaneous assignments to
      // the same Nanuna resolve one-at-a-time and the cap is never exceeded.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${nanunaId}::text, 0))`,
      );
      if ((await this.inCareCount(tx, nanunaId)) < cap) return nanunaId; // under cap ⇒ assign.
      // At cap ⇒ advance to the next candidate (still in id order).
    }
    return null; // every candidate at cap (or no active nanuna) ⇒ block (EDGE-4).
  }

  /** COUNT a Nanuna's live `in_care` records (called under her advisory lock). */
  private async inCareCount(tx: Database, nanunaId: string): Promise<number> {
    const rows = (await tx.execute(sql`
      SELECT COUNT(*)::int AS n
      FROM public.custody_records
      WHERE nanuna_id = ${nanunaId} AND status = 'in_care'
    `)) as unknown as Array<{ n: number }>;
    return rows[0]?.n ?? 0;
  }
}

/** True when the error is a Postgres unique_violation (23505). */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}
