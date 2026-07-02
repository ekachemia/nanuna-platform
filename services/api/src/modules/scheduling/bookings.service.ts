import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { bookings, type BookingRow } from '../../db/schema/bookings.js';
import { providers } from '../../db/schema/providers.js';
import { rooms } from '../../db/schema/rooms.js';
import { services } from '../../db/schema/services.js';
import type { Principal } from '../identity/auth/index.js';
import { SchedulingEventPublisher } from './scheduling.events.js';
import {
  type Booking,
  type BookingConflictError,
  CreateBookingRequest,
  type ListBookingsResponse,
  MAX_HORIZON_MS,
  MIN_LEAD_MS,
} from './dto/booking.dto.js';

/** SQLSTATE for a Postgres exclusion_violation (an EXCLUDE constraint fired). */
const EXCLUSION_VIOLATION = '23P01';

/** postgres-js surfaces the SQLSTATE on `.code` and the constraint on `.constraint_name`. */
interface PgError {
  code?: string;
  constraint_name?: string;
}

/**
 * scheduling — the BOOKINGS spine (us_book_appointment).
 *
 * A mother self-books a future appointment: validate end>start (EDGE-3), horizon +
 * lead against server now() (D-1, AC-4), and that service/provider/room all resolve
 * to active=true rows (EDGE-2); then INSERT one row at status='booked',
 * type='appointment', visit_id=NULL (§6). The §M+3.1 no-double-book race is decided
 * IN THE DATABASE by the two EXCLUDE constraints (provider + room) — NOT app logic
 * (D-2). A concurrent overlapping insert raises exclusion_violation (23P01); the
 * service maps it to the AC-2 409 "slot unavailable" and NO row is created (the
 * insert is atomic). There is deliberately no app-level "check availability then
 * insert" — that has a TOCTOU gap.
 *
 * mother_id is ALWAYS session-derived (principal.motherId), never client input
 * (§3, AC-6). A `booking.created` AUDIT_LOG row is written in the SAME transaction
 * as the insert (§M+2, AC-1); scheduling.booking.created is emitted AFTER commit.
 *
 * Childcare is optional (AC-5): no child association is taken or required; booking
 * is never gated on a child profile.
 *
 * Money: no money column lives on a booking — the fee/charge is billing's (§M+1);
 * this service reads services only to confirm active=true, never to price.
 */
@Injectable()
export class BookingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: SchedulingEventPublisher,
  ) {}

  /**
   * AC-1/AC-2/AC-3/AC-4/AC-5, EDGE-1/EDGE-2/EDGE-3/EDGE-4. Create the appointment.
   *
   * mother_id comes from the session Principal ONLY — a mother books for herself.
   * Any body-supplied mother id is impossible (the DTO has no such field, AC-6).
   */
  async createBooking(input: CreateBookingRequest, principal: Principal): Promise<Booking> {
    // §3, AC-6 — only a mother self-books; mother_id is her session identity, never
    // client input. Operators book via the sibling walk-in story (OOS-1).
    if (principal.role !== 'mother' || !principal.motherId) {
      throw new ForbiddenException({ status: 'forbidden' });
    }
    const motherId = principal.motherId;

    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);

    // EDGE-3 — end after start (also enforced by the Zod refine + the DB CHECK).
    if (!(endAt.getTime() > startAt.getTime())) {
      throw new UnprocessableEntityException({
        status: 'invalid_window',
        message: 'end_at must be after start_at',
      });
    }

    // AC-4 / D-1 — horizon + lead evaluated against SERVER now() (never the client
    // clock, clock-skew mitigation). start_at ∈ [now()+1h, now()+30d].
    const now = Date.now();
    const lead = startAt.getTime() - now;
    if (lead < MIN_LEAD_MS || lead > MAX_HORIZON_MS) {
      throw new UnprocessableEntityException({
        status: 'out_of_horizon',
        message: 'start_at must be at least 1 hour ahead and within 30 days',
      });
    }

    const result = await this.db.transaction(async (tx) => {
      // EDGE-2 — service/provider/room must all resolve to active=true rows. A
      // deactivated resource (even via a stale form) is rejected with no row.
      const [svc] = await tx
        .select({ active: services.active })
        .from(services)
        .where(eq(services.id, input.serviceId));
      if (!svc || !svc.active) {
        throw new UnprocessableEntityException({
          status: 'inactive_resource',
          message: 'service is not available',
        });
      }

      const [prov] = await tx
        .select({ active: providers.active })
        .from(providers)
        .where(eq(providers.id, input.providerId));
      if (!prov || !prov.active) {
        throw new UnprocessableEntityException({
          status: 'inactive_resource',
          message: 'provider is not available',
        });
      }

      const [room] = await tx
        .select({ active: rooms.active })
        .from(rooms)
        .where(eq(rooms.id, input.roomId));
      if (!room || !room.active) {
        throw new UnprocessableEntityException({
          status: 'inactive_resource',
          message: 'room is not available',
        });
      }

      // The insert IS the golden race (AC-2, §M+3.1). The two EXCLUDE constraints
      // decide it in the DB; a conflicting overlapping insert raises 23P01, which
      // rolls back this transaction (no row, no audit) and is mapped to a 409 below.
      const [created] = await tx
        .insert(bookings)
        .values({
          motherId,
          serviceId: input.serviceId,
          providerId: input.providerId,
          roomId: input.roomId,
          type: 'appointment',
          status: 'booked',
          startAt,
          endAt, // AC-3 — the chosen window, not the catalog default
          visitId: null, // set at arrival (§6)
          cancellationFeeGel: null, // set by us_cancel_reschedule
        })
        .returning();

      const row = created!;

      // §M+2 audit — booking.created, actor = the mother, in the SAME transaction.
      await tx.insert(auditLog).values({
        actorUserId: motherId,
        action: 'booking.created',
        entity: 'bookings',
        entityId: row.id,
        before: null,
        after: this.auditSnapshot(row),
      });

      return row;
    }).catch((e: unknown) => {
      throw this.mapInsertError(e);
    });

    // Emit AFTER commit (DEP-5). A publish failure must never roll back a committed
    // booking — the publisher never throws.
    this.events.publish({
      type: 'scheduling.booking.created',
      bookingId: result.id,
      motherId: result.motherId,
      serviceId: result.serviceId,
      providerId: result.providerId,
      roomId: result.roomId,
      startAt: result.startAt.toISOString(),
      endAt: result.endAt.toISOString(),
    });

    return this.toResponse(result);
  }

  /**
   * AC-6 — a mother reads HER OWN bookings only. The tenant scope is
   * principal.motherId (from the session), NEVER a client-supplied id
   * (scoping-tenant-queries). RLS (migration 0011) is the data-layer backstop.
   */
  async listOwnBookings(principal: Principal): Promise<ListBookingsResponse> {
    if (principal.role !== 'mother' || !principal.motherId) {
      throw new ForbiddenException({ status: 'forbidden' });
    }
    const rows = await this.db
      .select()
      .from(bookings)
      .where(eq(bookings.motherId, principal.motherId))
      .orderBy(desc(bookings.startAt));
    return { bookings: rows.map((r) => this.toResponse(r)) };
  }

  /**
   * Map an insert failure to the API shape. An exclusion_violation (23P01) is the
   * §M+3.1 race loser ⇒ 409 slot_unavailable (AC-2); conflictOn is attributed
   * best-effort from the constraint name (RISK-2). Anything else re-throws (a
   * NestJS HttpException from validation passes through unchanged).
   */
  private mapInsertError(e: unknown): unknown {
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

  /** Full row snapshot for a create audit (§M+2). No secrets in a booking row. */
  private auditSnapshot(row: BookingRow): Record<string, unknown> {
    return {
      id: row.id,
      motherId: row.motherId,
      serviceId: row.serviceId,
      providerId: row.providerId,
      roomId: row.roomId,
      type: row.type,
      status: row.status,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
    };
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
