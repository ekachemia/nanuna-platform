import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { users } from '../../db/schema/users.js';
import { visits, type VisitRow } from '../../db/schema/visits.js';
import type { Principal } from '../identity/auth/index.js';
import { BillingEventPublisher } from './billing.events.js';
import type { OpenVisitResponse, VisitDto } from './dto/visit.dto.js';

/**
 * billing — the VISIT spine (us_open_visit).
 *
 * Opens the single OPEN visit a mother's day accrues to (§1/§6). The whole story
 * turns on the §M+3.2 golden race: two concurrent opens must never produce two
 * open visits. That guarantee lives at the DATABASE — the partial-unique index
 * visits_one_open_per_mother — NOT in app logic (D-2). Re-open is idempotent:
 * INSERT ... ON CONFLICT DO NOTHING + read-back of the live open visit, so the
 * loser of the race (or a double-click) lands on the SAME tab with no second row
 * and NO spurious audit/event (AC-2/AC-3, EDGE-1, D-3).
 *
 * Authorization is the §3 operator spine (enforced in the controller by the
 * RolesGuard); this service additionally validates the target motherId resolves
 * to a role='mother' user (AC-4, EDGE-3). opened_by is ALWAYS the authenticated
 * operator from the session, never client input (§3).
 *
 * Money: total_gel is tetri (integer minor units, §M+1), 0 at open (D-4); no
 * amount is computed here. A `visit.opened` AUDIT_LOG row is written in the SAME
 * transaction as the create, on a genuine create ONLY (§M+2).
 */
@Injectable()
export class BillingService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: BillingEventPublisher,
  ) {}

  /**
   * AC-1/AC-2/AC-3, EDGE-1/EDGE-2/EDGE-3. Open (or reuse) the mother's single
   * open visit.
   *
   * Steps (all in ONE transaction so the audit is atomic with the create):
   *  1. Validate motherId resolves to a role='mother' USERS row — else 404
   *     unknown_mother with no write (AC-4, EDGE-3).
   *  2. INSERT ... ON CONFLICT ON CONSTRAINT visits_one_open_per_mother
   *     DO NOTHING RETURNING *. A partial-unique index is the ON CONFLICT target
   *     (RISK-1: pinned by NAME so the predicate is inferable).
   *  3a. Row returned  ⇒ a NEW visit was created ⇒ write `visit.opened` audit
   *      (before=null, after=row), respond created:true (201). Emit
   *      billing.visit.opened AFTER commit (D-3).
   *  3b. No row returned ⇒ an open visit already existed (the conflict) ⇒ SELECT
   *      the live open visit and respond created:false (200) — no audit, no event
   *      (AC-2/D-3). Read-back sees the committed winner under READ COMMITTED
   *      (RISK-2), so the loser never sees a 500 (AC-3).
   */
  async openVisit(motherId: string, operator: Principal): Promise<OpenVisitResponse> {
    const result = await this.db.transaction(async (tx) => {
      // Step 1 — mother validation (AC-4, EDGE-3). No write on failure.
      const [target] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, motherId));

      if (!target) throw new NotFoundException({ status: 'unknown_mother' });
      if (target.role !== 'mother') throw new NotFoundException({ status: 'unknown_mother' });

      // Step 2 — idempotent, race-safe open. The DB partial-unique index (not app
      // logic) is the single-open authority (§M+3.2). DO NOTHING makes a
      // conflicting insert return zero rows rather than raising (D-3).
      const inserted = await tx
        .insert(visits)
        .values({
          motherId,
          status: 'open',
          openedBy: operator.userId,
          totalGel: 0, // tetri (§M+1), finalized at close (D-4)
        })
        .onConflictDoNothing({ target: visits.motherId, where: sql`status = 'open'` })
        .returning();

      const created = inserted[0];

      if (created) {
        // Step 3a — genuine create ⇒ §M+2 audit (visit.opened), in-transaction.
        await tx.insert(auditLog).values({
          actorUserId: operator.userId,
          action: 'visit.opened',
          entity: 'visits',
          entityId: created.id,
          before: null,
          after: this.auditSnapshot(created),
        });
        return { visit: created, created: true as const };
      }

      // Step 3b — conflict ⇒ reuse the live open visit. No audit, no event.
      const [existing] = await tx
        .select()
        .from(visits)
        .where(and(eq(visits.motherId, motherId), eq(visits.status, 'open')));

      // RISK-2: the winner committed before this fresh statement reads, so the
      // loser resolves to exactly one row rather than a 500 (AC-3). Defensive
      // guard only — the constraint guarantees the row exists on conflict.
      if (!existing) throw new NotFoundException({ status: 'open_visit_not_found' });
      return { visit: existing, created: false as const };
    });

    // Emit the event AFTER commit, only on a genuine create (AC-2/D-3). A publish
    // failure must never roll back a committed visit — the publisher never throws.
    if (result.created) {
      this.events.publish({
        type: 'billing.visit.opened',
        visitId: result.visit.id,
        motherId: result.visit.motherId,
        openedBy: result.visit.openedBy,
      });
    }

    return { visit: this.toResponse(result.visit), created: result.created };
  }

  /**
   * A mother reads HER OWN open/most-recent visit; the tenant scope is
   * principal.motherId (from the session), never a client-supplied id (§3,
   * scoping-tenant-queries). Returns the open visit if one exists. 404 if she has
   * none. RLS (migration 0009) is the data-layer backstop.
   */
  async getOwnOpenVisit(operator: Principal): Promise<VisitDto> {
    if (operator.role !== 'mother' || !operator.motherId) {
      // Only a mother has an own-visit; operators use the operator read paths.
      throw new ForbiddenException({ status: 'forbidden' });
    }
    const [row] = await this.db
      .select()
      .from(visits)
      .where(and(eq(visits.motherId, operator.motherId), eq(visits.status, 'open')));

    if (!row) throw new NotFoundException({ status: 'no_open_visit' });
    return this.toResponse(row);
  }

  /** Full row snapshot for a create audit (§M+2). No secrets in a visit row. */
  private auditSnapshot(row: VisitRow): Record<string, unknown> {
    return {
      id: row.id,
      motherId: row.motherId,
      status: row.status,
      openedBy: row.openedBy,
      totalGel: row.totalGel,
    };
  }

  private toResponse(row: VisitRow): VisitDto {
    return {
      id: row.id,
      motherId: row.motherId,
      status: row.status,
      openedAt: row.openedAt.toISOString(),
      openedBy: row.openedBy,
      closedAt: row.closedAt ? row.closedAt.toISOString() : null,
      closedBy: row.closedBy ?? null,
      totalGel: row.totalGel,
      paymentMethod: (row.paymentMethod as 'desk' | 'wallet' | null) ?? null,
      settledAt: row.settledAt ? row.settledAt.toISOString() : null,
      settledBy: row.settledBy ?? null,
    };
  }
}
