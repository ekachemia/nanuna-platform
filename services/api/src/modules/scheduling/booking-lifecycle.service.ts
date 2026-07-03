import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { bookings, type BookingRow } from '../../db/schema/bookings.js';
import { services } from '../../db/schema/services.js';
import type { Principal } from '../identity/auth/index.js';
import { SchedulingEventPublisher } from './scheduling.events.js';
import {
  type Booking,
  type BookingConflictError,
  MAX_HORIZON_MS,
  MIN_LEAD_MS,
} from './dto/booking.dto.js';
import {
  type CancelBookingResponse,
  FREE_CANCEL_CUTOFF_MS,
  lateCancelNoShowFeeTetri,
  type NoShowResponse,
  type RescheduleRequest,
  type ReverseNoShowResponse,
} from './dto/booking-lifecycle.dto.js';

/** SQLSTATE for a Postgres exclusion_violation (an EXCLUDE constraint fired). */
const EXCLUSION_VIOLATION = '23P01';

/** postgres-js surfaces the SQLSTATE on `.code` and the constraint on `.constraint_name`. */
interface PgError {
  code?: string;
  constraint_name?: string;
}

/**
 * scheduling — the BOOKINGS lifecycle exits + reschedule (us_cancel_reschedule).
 *
 * Closes the §M BOOKINGS lifecycle owned by scheduling: cancel (booked → cancelled),
 * reschedule (window/resource change, stays booked), no-show (booked → no_show,
 * operator-only), reverse-no-show (no_show → booked, operator-only, pre-settlement).
 *
 * MONEY (§M+1, D-2/D-4): the late-cancel / no-show fee is COMPUTED as 50% of the booked
 * service price — `round(service.price_gel * 0.5)` integer tetri, GEL — read via the
 * booking's service_id, never a flat/config amount and never hardcoded. NO money moves
 * here (OOS-1/OOS-2): this service RECORDS `cancellation_fee_gel` on the booking and
 * SIGNALS billing via `scheduling.booking.cancelled`; billing creates the LINE_ITEM,
 * payments charges at settlement (§10, Q-2).
 *
 * The 24h rule (D-1, EDGE-2): free cancellation iff `(start_at - now()) >= 24h` against
 * SERVER now() (never the client clock); at exactly 24h it is free, 23h59m incurs the fee.
 *
 * CONCURRENCY / atomicity (D-3, RISK-1, EDGE-1/EDGE-3):
 *   - Reschedule is a single `UPDATE ... SET window WHERE id AND status='booked'`; the two
 *     §M+3.1 EXCLUDE constraints re-validate atomically. On 23P01 the row is UNCHANGED and
 *     we return the AC-4 409 slot_unavailable (no half-moved state).
 *   - Cancel/no-show/reverse each use a CONDITIONAL `UPDATE ... WHERE id AND status=<from>`
 *     inside a transaction: the row lock guarantees exactly one concurrent request
 *     transitions the state (updated===1 wins, applies the fee + writes ONE audit row);
 *     a loser finds 0 rows updated and reports the current state as a no-op — no second
 *     fee, no duplicate audit (EDGE-3 idempotency, including under concurrency).
 *
 * TENANCY (§3, AC-6): a mother may act ONLY on her own bookings — every mother-scoped
 * mutation filters by `mother_id = principal.motherId` (session-derived, never client
 * input). A `reception_admin`/`admin` operator may act across mothers; no-show +
 * reverse-no-show are operator-only (AC-3, EDGE-5). The OPERATOR is the audit actor when
 * an operator drives; the mother is the actor when she drives her own.
 */
@Injectable()
export class BookingLifecycleService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: SchedulingEventPublisher,
  ) {}

  // -------------------------------------------------------------------------
  // Cancel (AC-1/AC-2, EDGE-2/EDGE-3/EDGE-4, AC-6)
  // -------------------------------------------------------------------------
  /**
   * Cancel a booking. Free (>=24h out) ⇒ status=cancelled, fee stays NULL. Late (<24h)
   * ⇒ status=cancelled, fee = round(service.price_gel * 0.5), signalled to billing.
   * Idempotent: re-cancelling an already-cancelled booking is a no-op (EDGE-3).
   */
  async cancelBooking(
    bookingId: string,
    principal: Principal,
  ): Promise<CancelBookingResponse> {
    const isOperator = this.assertActor(principal);

    const outcome = await this.db.transaction(async (tx) => {
      // Load + tenant-scope (AC-6): a mother sees only her own row (a foreign row is a
      // 404, never a leak); an operator loads across mothers. FOR UPDATE serialises a
      // concurrent double-cancel so only one applies the fee (EDGE-3 under concurrency).
      const row = await this.loadForUpdate(tx, bookingId, principal, isOperator);

      // EDGE-3 — already cancelled ⇒ no-op, no second fee, no duplicate audit.
      if (row.status === 'cancelled') {
        return {
          response: {
            status: 'already_cancelled' as const,
            feeApplied: row.cancellationFeeGel != null,
            cancellationFeeGel: row.cancellationFeeGel ?? null,
          },
          event: null,
        };
      }

      // EDGE-4 — only a 'booked' booking is cancellable here; in_progress/done/no_show
      // are handled elsewhere (the visit / no-show flows), not the calendar.
      if (row.status !== 'booked') {
        throw new UnprocessableEntityException({
          status: 'invalid_state',
          message: `booking cannot be cancelled from status '${row.status}'`,
        });
      }

      // D-1/EDGE-2 — free iff >=24h before start, against SERVER now() (inclusive at 24h).
      const free = row.startAt.getTime() - Date.now() >= FREE_CANCEL_CUTOFF_MS;
      const fee = free ? null : lateCancelNoShowFeeTetri(await this.servicePrice(tx, row.serviceId));

      const [updated] = await tx
        .update(bookings)
        .set({ status: 'cancelled', cancellationFeeGel: fee, updatedAt: new Date() })
        .where(eq(bookings.id, row.id))
        .returning();

      await this.audit(tx, principal, 'booking.cancelled', row, updated!);

      return {
        response: {
          status: 'cancelled' as const,
          feeApplied: fee != null,
          cancellationFeeGel: fee,
        },
        event: fee != null ? this.cancelledEvent(updated!) : null,
      };
    });

    if (outcome.event) this.events.publishCancelled(outcome.event);
    return outcome.response;
  }

  // -------------------------------------------------------------------------
  // Reschedule (AC-4/AC-5, EDGE-1/EDGE-4, AC-6)
  // -------------------------------------------------------------------------
  /**
   * Move a booking to a new window (and optionally a new provider/room). Re-runs §M+3.1
   * (the DB EXCLUDE constraints) + horizon/lead as a single atomic UPDATE. On conflict the
   * row is UNCHANGED (EDGE-1) and we throw the AC-4 409. Booking stays 'booked'.
   */
  async rescheduleBooking(
    bookingId: string,
    input: RescheduleRequest,
    principal: Principal,
  ): Promise<Booking> {
    const isOperator = this.assertActor(principal);

    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);

    // end_at>start_at (also enforced by the Zod refine + the DB CHECK).
    if (!(endAt.getTime() > startAt.getTime())) {
      throw new UnprocessableEntityException({
        status: 'invalid_window',
        message: 'end_at must be after start_at',
      });
    }

    // AC-5/D-3 — horizon + lead re-checked against SERVER now(), same rule as create.
    const lead = startAt.getTime() - Date.now();
    if (lead < MIN_LEAD_MS || lead > MAX_HORIZON_MS) {
      throw new UnprocessableEntityException({
        status: 'out_of_horizon',
        message: 'start_at must be at least 1 hour ahead and within 30 days',
      });
    }

    const result = await this.db
      .transaction(async (tx) => {
        // Existence + tenant scope + EDGE-4 state guard. FOR UPDATE also fixes the row so
        // the constraint re-check on UPDATE is the sole arbiter (§M+3.1).
        const row = await this.loadForUpdate(tx, bookingId, principal, isOperator);
        if (row.status !== 'booked') {
          throw new UnprocessableEntityException({
            status: 'invalid_state',
            message: `booking cannot be rescheduled from status '${row.status}'`,
          });
        }

        // Single atomic UPDATE — the two §M+3.1 EXCLUDE constraints re-validate against all
        // other active bookings. On overlap the UPDATE raises 23P01 → the txn rolls back →
        // the row is UNCHANGED (EDGE-1). optional provider/room change (AC-4).
        const [updated] = await tx
          .update(bookings)
          .set({
            startAt,
            endAt,
            providerId: input.providerId ?? row.providerId,
            roomId: input.roomId ?? row.roomId,
            updatedAt: new Date(),
          })
          .where(and(eq(bookings.id, row.id), eq(bookings.status, 'booked')))
          .returning();

        // §M+2 audit — booking.rescheduled with BEFORE/AFTER windows.
        await this.audit(tx, principal, 'booking.rescheduled', row, updated!);
        return updated!;
      })
      .catch((e: unknown) => {
        throw this.mapUpdateError(e);
      });

    return this.toResponse(result);
  }

  // -------------------------------------------------------------------------
  // No-show (AC-3) — operator-only
  // -------------------------------------------------------------------------
  /** Mark a passed, still-booked booking no_show + record the 50% fee (operator-only). */
  async markNoShow(bookingId: string, principal: Principal): Promise<NoShowResponse> {
    this.assertOperator(principal);

    const outcome = await this.db.transaction(async (tx) => {
      const row = await this.loadForUpdate(tx, bookingId, principal, true);

      // AC-3 — only a booked booking whose start has passed can be a no-show.
      if (row.status !== 'booked') {
        throw new UnprocessableEntityException({
          status: 'invalid_state',
          message: `booking cannot be marked no_show from status '${row.status}'`,
        });
      }
      if (!(row.startAt.getTime() < Date.now())) {
        throw new UnprocessableEntityException({
          status: 'not_passed',
          message: 'booking start_at has not passed yet',
        });
      }

      const fee = lateCancelNoShowFeeTetri(await this.servicePrice(tx, row.serviceId));
      const [updated] = await tx
        .update(bookings)
        .set({ status: 'no_show', cancellationFeeGel: fee, updatedAt: new Date() })
        .where(eq(bookings.id, row.id))
        .returning();

      await this.audit(tx, principal, 'booking.no_show', row, updated!);
      return { response: { status: 'no_show' as const, cancellationFeeGel: fee }, event: this.cancelledEvent(updated!) };
    });

    this.events.publishCancelled(outcome.event);
    return outcome.response;
  }

  // -------------------------------------------------------------------------
  // Reverse no-show (EDGE-5) — operator-only, pre-settlement
  // -------------------------------------------------------------------------
  /** Reverse a no_show back to booked + clear the fee, signalling billing to reverse it. */
  async reverseNoShow(bookingId: string, principal: Principal): Promise<ReverseNoShowResponse> {
    this.assertOperator(principal);

    const outcome = await this.db.transaction(async (tx) => {
      const row = await this.loadForUpdate(tx, bookingId, principal, true);
      if (row.status !== 'no_show') {
        throw new UnprocessableEntityException({
          status: 'invalid_state',
          message: `only a no_show booking can be reversed (was '${row.status}')`,
        });
      }

      const [updated] = await tx
        .update(bookings)
        .set({ status: 'booked', cancellationFeeGel: null, updatedAt: new Date() })
        .where(eq(bookings.id, row.id))
        .returning();

      await this.audit(tx, principal, 'booking.no_show_reversed', row, updated!);
      // Correction signal so billing reverses the fee LINE_ITEM (cross-service, EDGE-5).
      return {
        response: { status: 'booked' as const, cancellationFeeGel: null },
        event: { ...this.cancelledEvent(updated!), cancellationFeeGel: null, reversal: true },
      };
    });

    this.events.publishCancelled(outcome.event);
    return outcome.response;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** True iff an operator (reception_admin/admin); a mother returns false; else 403. */
  private assertActor(principal: Principal): boolean {
    if (principal.role === 'reception_admin' || principal.role === 'admin') return true;
    if (principal.role === 'mother' && principal.motherId) return false;
    throw new ForbiddenException({ status: 'forbidden' });
  }

  /** No-show + reverse are operator-only (AC-3, EDGE-5). */
  private assertOperator(principal: Principal): void {
    if (principal.role !== 'reception_admin' && principal.role !== 'admin') {
      throw new ForbiddenException({ status: 'forbidden' });
    }
  }

  /**
   * Load the booking under a row lock (FOR UPDATE). Tenant-scoped: a mother is filtered to
   * `mother_id = principal.motherId` (session-derived — §3, AC-6), so another mother's
   * booking is invisible (404, never a leak). An operator loads across mothers. The lock
   * serialises concurrent state transitions so exactly one wins (EDGE-3 idempotency).
   */
  private async loadForUpdate(
    tx: Database,
    bookingId: string,
    principal: Principal,
    isOperator: boolean,
  ): Promise<BookingRow> {
    const where = isOperator
      ? eq(bookings.id, bookingId)
      : and(eq(bookings.id, bookingId), eq(bookings.motherId, principal.motherId!));
    const [row] = await tx.select().from(bookings).where(where).for('update');
    if (!row) throw new NotFoundException({ status: 'not_found', message: 'booking not found' });
    return row;
  }

  /** Read the booked service price (tetri) — the fee is 50% of it (D-2, DEP-4). */
  private async servicePrice(tx: Database, serviceId: string): Promise<number> {
    const [svc] = await tx.select({ priceGel: services.priceGel }).from(services).where(eq(services.id, serviceId));
    if (!svc) {
      // A booking always references a service (FK); a missing row is a data-integrity fault.
      throw new UnprocessableEntityException({ status: 'service_missing', message: 'booked service not found' });
    }
    return svc.priceGel;
  }

  /** §M+2 audit — one row per state change, before/after snapshots, actor = the driver. */
  private async audit(
    tx: Database,
    principal: Principal,
    action: string,
    before: BookingRow,
    after: BookingRow,
  ): Promise<void> {
    await tx.insert(auditLog).values({
      actorUserId: principal.userId,
      action,
      entity: 'bookings',
      entityId: after.id,
      before: this.auditSnapshot(before),
      after: this.auditSnapshot(after),
    });
  }

  /** Redacted snapshot for audit (§M+2). No secrets on a booking row. */
  private auditSnapshot(row: BookingRow): Record<string, unknown> {
    return {
      id: row.id,
      motherId: row.motherId,
      serviceId: row.serviceId,
      providerId: row.providerId,
      roomId: row.roomId,
      status: row.status,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      cancellationFeeGel: row.cancellationFeeGel ?? null,
    };
  }

  private cancelledEvent(row: BookingRow) {
    return {
      type: 'scheduling.booking.cancelled' as const,
      bookingId: row.id,
      motherId: row.motherId,
      serviceId: row.serviceId,
      status: row.status as 'cancelled' | 'no_show' | 'booked',
      cancellationFeeGel: row.cancellationFeeGel ?? null,
    };
  }

  /**
   * Map a reschedule UPDATE failure. exclusion_violation (23P01) ⇒ the §M+3.1 race loser
   * ⇒ 409 slot_unavailable (AC-4, EDGE-1); the row is unchanged. Anything else re-throws
   * (a NestJS HttpException from the state/tenant guards passes through unchanged).
   */
  private mapUpdateError(e: unknown): unknown {
    const pg = e as PgError;
    if (pg?.code === EXCLUSION_VIOLATION) {
      const conflictOn: BookingConflictError['conflictOn'] =
        pg.constraint_name === 'bookings_no_provider_overlap'
          ? 'provider'
          : pg.constraint_name === 'bookings_no_room_overlap'
            ? 'room'
            : 'unknown';
      const body: BookingConflictError = {
        code: 'slot_unavailable',
        conflictOn,
        message: 'That slot is no longer available',
      };
      return new ConflictException(body);
    }
    return e;
  }

  private toResponse(row: BookingRow): Booking {
    return {
      id: row.id,
      motherId: row.motherId,
      serviceId: row.serviceId,
      providerId: row.providerId,
      roomId: row.roomId,
      visitId: row.visitId ?? null,
      type: row.type,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      status: row.status,
      cancellationFeeGel: row.cancellationFeeGel ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
