import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { children } from '../../db/schema/children.js';
import { custodyRecords } from '../../db/schema/custody-records.js';
import { lineItems } from '../../db/schema/line-items.js';
import { visits, type VisitRow } from '../../db/schema/visits.js';
import type { Principal } from '../identity/auth/index.js';
import { BillingEventPublisher } from './billing.events.js';
import type { CloseVisitResponse, MarkVisitPaidResponse } from './dto/close-visit.dto.js';
import type { VisitDto } from './dto/visit.dto.js';

/** The Drizzle transaction handle passed to a `db.transaction(async (tx) => …)`. */
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * billing — close the visit & finalize the tab; desk mark-paid (us_close_visit).
 *
 * Drives the §10 spine through open → closed → settled. Two acts, in their own
 * one-transaction each:
 *
 *  CLOSE (open → closed) — reception_admin/admin only (§3, AC-5):
 *   1. lock the visit FOR UPDATE + state check — a non-'open' visit is an
 *      idempotent NO-OP (AC-5/EDGE-5): no re-sum, no second event, no audit;
 *   2. §10 SAFETY GATE — any custody_records.status='in_care' on the visit blocks
 *      close with 409 children_in_care naming the children; the visit stays 'open',
 *      no total, no event, NO audit (AC-3/EDGE-1, D-2). Hard block, no override;
 *   3. finalize total = SUM(amount_gel) over non-voided line items (voided
 *      excluded; 0 when none — AC-1/AC-4/EDGE-3), tetri, VAT-inclusive (§M+1, D-3);
 *   4. conditional UPDATE ... WHERE id=:id AND status='open' — the AND status='open'
 *      predicate is the concurrency guard: a concurrent loser updates 0 rows and
 *      falls to the no-op path (EDGE-2);
 *   5. AUDIT_LOG visit.closed (before/after) in the SAME transaction (§M+2);
 *   6. emit billing.visit.closed once, AFTER commit, key visit:<id>:close.
 *
 *  MARK-PAID (closed → settled) — the mother for HER OWN visit OR an operator for
 *  any visit (§3, D-6), the MVP desk settlement (AC-2):
 *   1. lock the visit FOR UPDATE + ownership re-check (§3); a mother on ANOTHER
 *      mother's visit ⇒ 403 (RLS own-row is the data-layer backstop);
 *   2. state check — 'settled' ⇒ idempotent no-op (AC-5/EDGE-6); 'open' ⇒ 409
 *      visit_not_closed (cannot settle an unclosed visit — EDGE-7); must be 'closed';
 *   3. conditional UPDATE ... WHERE id=:id AND status='closed' (the concurrency
 *      guard, EDGE-2): status='settled', payment_method='desk', settled_by=session
 *      actor, settled_at=now;
 *   4. AUDIT_LOG visit.settled (before/after) in the SAME transaction (§M+2);
 *   5. emit billing.visit.settled once, AFTER commit, key visit:<id>:settle
 *      (§M+3.4 — the exactly-once key; the settlement receipt fires on this).
 *
 * Billing FINALIZES (close) and RECORDS desk payment (mark-paid); it NEVER charges
 * the wallet in MVP (D-1). closed_by / settled_by always come from the session,
 * never the client (§3).
 */
@Injectable()
export class CloseVisitService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: BillingEventPublisher,
  ) {}

  /**
   * AC-1/AC-3/AC-4/AC-5, EDGE-1/EDGE-2/EDGE-3/EDGE-5. Close an open visit:
   * finalize the tab, enforce the §10 in-care gate, transition open → closed.
   * Operator-only (enforced by the controller RolesGuard).
   */
  async closeVisit(visitId: string, operator: Principal): Promise<CloseVisitResponse> {
    const result = await this.db.transaction(async (tx) => {
      // Step 1 — lock + state check (idempotent no-op on a non-'open' visit).
      const [visit] = await tx.select().from(visits).where(eq(visits.id, visitId)).for('update');
      if (!visit) throw new NotFoundException({ status: 'visit_not_found' });

      if (visit.status !== 'open') {
        // AC-5/EDGE-5 — already closed/settled/payment_pending ⇒ no re-sum, no
        // second event, no duplicate audit. Respond with the current state.
        return { visit, closed: false as const };
      }

      // Step 2 — §10 SAFETY GATE (AC-3/EDGE-1, D-2). Any child still in_care on
      // this visit blocks close. Read is same-schema (public.custody_records);
      // names come from public.children for the block message (DEP-4). Hard reject.
      const inCare = await tx
        .select({
          childId: custodyRecords.childId,
          name: children.name,
          nanunaId: custodyRecords.nanunaId,
        })
        .from(custodyRecords)
        .leftJoin(children, eq(children.id, custodyRecords.childId))
        .where(and(eq(custodyRecords.visitId, visitId), eq(custodyRecords.status, 'in_care')));

      if (inCare.length > 0) {
        // Reject: visit stays 'open', no total, no event, NO audit (EDGE-1).
        throw new ConflictException({
          error: 'children_in_care',
          children: inCare.map((r) => ({
            childId: r.childId,
            name: r.name ?? 'Unknown child',
            nanunaId: r.nanunaId ?? null,
          })),
        });
      }

      // Step 3 — finalize total from NON-VOIDED line items (AC-1/AC-4/EDGE-3).
      // 0 when none. Integer minor units (tetri), VAT-inclusive (§M+1, D-3).
      const total = await this.sumNonVoided(tx, visitId);

      // Step 4 — conditional transition open → closed. The AND status='open'
      // predicate is the concurrency guard (EDGE-2): a concurrent loser (or a
      // double-click) updates 0 rows and falls to the no-op below.
      const [closed] = await tx
        .update(visits)
        .set({
          status: 'closed',
          totalGel: total,
          closedAt: new Date(),
          closedBy: operator.userId,
          updatedAt: new Date(),
        })
        .where(and(eq(visits.id, visitId), eq(visits.status, 'open')))
        .returning();

      if (!closed) {
        // Lost the race after the FOR UPDATE window was released (defensive): a
        // concurrent close committed first. Read back and no-op (EDGE-2).
        const [current] = await tx.select().from(visits).where(eq(visits.id, visitId));
        return { visit: current!, closed: false as const };
      }

      // Step 5 — §M+2 audit (visit.closed), in-transaction so an audit failure
      // rolls back the close (no unaudited money finalization).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'visit.closed',
        entity: 'visits',
        entityId: closed.id,
        before: this.auditSnapshot(visit),
        after: this.auditSnapshot(closed),
      });

      return { visit: closed, closed: true as const };
    });

    // Step 6 — emit billing.visit.closed AFTER commit, only on a REAL close
    // (AC-1). A publish failure must never roll back a committed close.
    if (result.closed) {
      this.events.publish({
        type: 'billing.visit.closed',
        visitId: result.visit.id,
        motherId: result.visit.motherId,
        totalGel: result.visit.totalGel,
        idempotencyKey: `visit:${result.visit.id}:close`,
      });
    }

    return {
      visit: this.toResponse(result.visit),
      totalGel: result.visit.totalGel,
      closed: result.closed,
    };
  }

  /**
   * AC-2/AC-5, EDGE-2/EDGE-6/EDGE-7. Record the MVP desk payment: transition
   * closed → settled with payment_method='desk'. Callable by the mother for HER
   * OWN visit (visit.mother_id = auth.uid()) OR an operator for any visit (D-6).
   */
  async markVisitPaid(visitId: string, actor: Principal): Promise<MarkVisitPaidResponse> {
    const result = await this.db.transaction(async (tx) => {
      // Step 1 — lock + ownership re-check (§3, scoping-tenant-queries). A mother
      // may settle ONLY her own visit; the tenant scope is her session motherId,
      // never a client id. RLS own-row (0009) is the data-layer backstop.
      const [visit] = await tx.select().from(visits).where(eq(visits.id, visitId)).for('update');
      if (!visit) throw new NotFoundException({ status: 'visit_not_found' });

      const isOperator = actor.role === 'reception_admin' || actor.role === 'admin';
      const isOwnerMother =
        actor.role === 'mother' && actor.motherId != null && visit.motherId === actor.motherId;
      if (!isOperator && !isOwnerMother) {
        // A mother on another mother's visit (or any non-authorized role) ⇒ 403.
        throw new ForbiddenException({ status: 'forbidden' });
      }

      // Step 2 — state check.
      if (visit.status === 'settled') {
        // AC-5/EDGE-6 — re-marking a settled visit is a no-op: no second event,
        // no duplicate audit, settlement fields unchanged.
        return { visit, settled: false as const };
      }
      if (visit.status !== 'closed') {
        // EDGE-7 — cannot settle an unclosed ('open'/reserved) visit.
        throw new ConflictException({
          error: 'visit_not_closed',
          currentStatus: visit.status,
        });
      }

      // Step 3 — conditional transition closed → settled. The AND status='closed'
      // predicate is the concurrency guard (EDGE-2): a concurrent loser updates 0
      // rows and falls to the no-op below.
      const [settled] = await tx
        .update(visits)
        .set({
          status: 'settled',
          paymentMethod: 'desk', // MVP desk payment (D-4); 'wallet' in Wave 2
          settledBy: actor.userId, // whoever marked it (mother or operator), from session
          settledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(visits.id, visitId), eq(visits.status, 'closed')))
        .returning();

      if (!settled) {
        const [current] = await tx.select().from(visits).where(eq(visits.id, visitId));
        return { visit: current!, settled: false as const };
      }

      // Step 4 — §M+2 audit (visit.settled), in-transaction.
      await tx.insert(auditLog).values({
        actorUserId: actor.userId,
        action: 'visit.settled',
        entity: 'visits',
        entityId: settled.id,
        before: this.auditSnapshot(visit),
        after: this.auditSnapshot(settled),
      });

      return { visit: settled, settled: true as const };
    });

    // Step 5 — emit billing.visit.settled AFTER commit, only on a REAL settle
    // (AC-2/EDGE-6). Visit-derived key = exactly-once (§M+3.4). Never on a no-op.
    if (result.settled) {
      this.events.publish({
        type: 'billing.visit.settled',
        visitId: result.visit.id,
        motherId: result.visit.motherId,
        totalGel: result.visit.totalGel,
        paymentMethod: 'desk',
        idempotencyKey: `visit:${result.visit.id}:settle`,
      });
    }

    return {
      visit: this.toResponse(result.visit),
      totalGel: result.visit.totalGel,
      settled: result.settled,
    };
  }

  /**
   * SUM(amount_gel) over the visit's NON-VOIDED line items (voided_at IS NULL);
   * 0 when there are none. Runs inside the caller's transaction so the total is
   * atomic with the close. Integer minor units (tetri), VAT-inclusive (§M+1, D-3).
   */
  private async sumNonVoided(tx: Tx, visitId: string): Promise<number> {
    const [agg] = await tx
      .select({ total: sql<number>`coalesce(sum(${lineItems.amountGel}), 0)::bigint` })
      .from(lineItems)
      .where(and(eq(lineItems.visitId, visitId), isNull(lineItems.voidedAt)));
    return Number(agg?.total ?? 0);
  }

  /** Full row snapshot for a §M+2 audit. A visit row holds no secrets. */
  private auditSnapshot(row: VisitRow): Record<string, unknown> {
    return {
      id: row.id,
      motherId: row.motherId,
      status: row.status,
      totalGel: row.totalGel,
      closedBy: row.closedBy ?? null,
      paymentMethod: row.paymentMethod ?? null,
      settledBy: row.settledBy ?? null,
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
