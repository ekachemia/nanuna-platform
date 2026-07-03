import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { bookings, type BookingRow } from '../../db/schema/bookings.js';
import { providers } from '../../db/schema/providers.js';
import { rooms } from '../../db/schema/rooms.js';
import { services } from '../../db/schema/services.js';
import { users } from '../../db/schema/users.js';
import type { Principal } from '../identity/auth/index.js';
import { SchedulingEventPublisher } from './scheduling.events.js';
import {
  type Booking,
  type BookingConflictError,
  type CreateWalkInRequest,
} from './dto/walk-in.dto.js';

/** SQLSTATE for a Postgres exclusion_violation (an EXCLUDE constraint fired). */
const EXCLUSION_VIOLATION = '23P01';

/** postgres-js surfaces the SQLSTATE on `.code` and the constraint on `.constraint_name`. */
interface PgError {
  code?: string;
  constraint_name?: string;
}

/**
 * scheduling — the reception-created WALK-IN path (us_walk_in_booking).
 *
 * A reception_admin slots an on-arrival walk-in for a chosen mother. It REUSES the
 * exact public.bookings table + the two §M+3.1 EXCLUDE constraints from
 * us_book_appointment (no new migration): walk-ins and appointments share ONE
 * constraint space, so a walk-in cannot double-book a provider/room held by an
 * appointment, and vice-versa (EDGE-1, AC-2). The insert IS the golden race — the DB
 * decides it, not app logic; a conflicting overlapping insert raises 23P01 which
 * rolls back the txn (no row, no audit) and maps to the AC-2 409 "slot unavailable".
 *
 * Two structural differences from BookingsService.createBooking (D-3, D-2):
 *   1. mother_id is SERVER-RESOLVED from the body's `motherId`, validated as an
 *      existing role='mother' user (D-3, AC-1) — the operator books FOR her, so the
 *      row belongs to the mother; the OPERATOR (principal.userId) is the audit actor
 *      (§M+2), never the row owner, and `motherId` is never trusted raw.
 *   2. NO 1h-lead / 30-day-horizon (D-2, AC-4) — a walk-in starts now by definition;
 *      `startAt` defaults to server now() when omitted. Only no-double-book +
 *      active-resource (EDGE-3) checks gate it.
 *
 * The walk-in is created type='walk_in', status='in_progress', visit_id=NULL (D-1,
 * AC-1). Childcare is never required (AC-5): the DTO has no child field. Money: no
 * money column on a booking (§M+1) — the fee is billing's (OOS-4).
 */
@Injectable()
export class WalkInService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: SchedulingEventPublisher,
  ) {}

  /**
   * AC-1/AC-2/AC-3/AC-4/AC-5, EDGE-1/EDGE-2/EDGE-3/EDGE-4. Create the walk-in.
   *
   * The operator drives; a non-operator role is rejected 403 (defence-in-depth
   * behind the controller's RolesGuard). mother_id is resolved from the body and
   * validated role='mother' (D-3), never the operator's session.
   */
  async createWalkIn(input: CreateWalkInRequest, principal: Principal): Promise<Booking> {
    // §3, D-3 — only reception/admin slots a walk-in (defence-in-depth; the route is
    // also RolesGuard('reception_admin','admin'). The operator is the audit actor.
    if (principal.role !== 'reception_admin' && principal.role !== 'admin') {
      throw new ForbiddenException({ status: 'forbidden' });
    }
    const actorUserId = principal.userId;

    // D-2 / AC-4 — a walk-in starts NOW by definition; `startAt` defaults to server
    // now() when omitted. There is deliberately NO horizon/lead check (unlike the
    // appointment flow). The window still must be positive (EDGE-3).
    const startAt = input.startAt ? new Date(input.startAt) : new Date();
    const endAt = new Date(input.endAt);
    if (!(endAt.getTime() > startAt.getTime())) {
      throw new UnprocessableEntityException({
        status: 'invalid_window',
        message: 'end_at must be after start_at',
      });
    }

    const result = await this.db
      .transaction(async (tx) => {
        // D-3 / AC-1 — motherId must resolve to an existing role='mother' user. This
        // is server-side validation of a body field (reception books FOR the mother);
        // it is never taken raw and never from the operator's session.
        const [mother] = await tx
          .select({ role: users.role })
          .from(users)
          .where(eq(users.id, input.motherId));
        if (!mother || mother.role !== 'mother') {
          throw new UnprocessableEntityException({
            status: 'invalid_mother',
            message: 'motherId must reference a mother account',
          });
        }

        // EDGE-3 — service/provider/room must all resolve to active=true rows.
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

        // The insert IS the golden race (AC-2, §M+3.1, EDGE-1). The SAME two EXCLUDE
        // constraints as appointments decide it in the DB; because their partial
        // WHERE includes 'in_progress', this walk-in both respects existing bookings
        // and blocks future overlapping ones. A conflicting insert raises 23P01,
        // rolls back this txn (no row, no audit), and is mapped to a 409 below.
        const [created] = await tx
          .insert(bookings)
          .values({
            motherId: input.motherId, // validated role='mother' above (D-3)
            serviceId: input.serviceId,
            providerId: input.providerId,
            roomId: input.roomId,
            type: 'walk_in',
            status: 'in_progress', // D-1 — born in_progress on arrival
            startAt,
            endAt, // AC-3 — the chosen window, not the catalog default
            visitId: null, // binds to the open visit at arrival (§6, OOS-3)
            cancellationFeeGel: null,
          })
          .returning();

        const row = created!;

        // §M+2 audit — booking.created, ACTOR = the OPERATOR (not the mother), in the
        // SAME transaction as the insert (status is born at in_progress).
        await tx.insert(auditLog).values({
          actorUserId,
          action: 'booking.created',
          entity: 'bookings',
          entityId: row.id,
          before: null,
          after: this.auditSnapshot(row),
        });

        return row;
      })
      .catch((e: unknown) => {
        throw this.mapInsertError(e);
      });

    // Emit AFTER commit. A publish failure must never roll back a committed walk-in —
    // the publisher never throws.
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
   * Map an insert failure to the API shape. An exclusion_violation (23P01) is the
   * §M+3.1 race loser ⇒ 409 slot_unavailable (AC-2); conflictOn is attributed
   * best-effort from the constraint name. Anything else re-throws unchanged (a NestJS
   * HttpException from validation passes through).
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
        message: 'That resource is busy for the requested window',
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
