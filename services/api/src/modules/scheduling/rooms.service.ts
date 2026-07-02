import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { rooms, type RoomRow } from '../../db/schema/rooms.js';
import type { Principal } from '../identity/auth/index.js';
import type { ListStatus } from './dto/service.dto.js';
import {
  type CreateRoomRequest,
  type EditableRoomFields,
  type ListRoomsResponse,
  type Room,
  type UpdateRoomRequest,
  diffRoomForAudit,
} from './dto/room.dto.js';

/**
 * scheduling — rooms (us_providers_rooms).
 *
 * Thin CRUD over public.rooms, one of the two bookable resources the no-double-book
 * exclusion constraints (§M+3.1) check against (enforcement in the booking stories,
 * OOS-4; this story owns the `active` flag). Authorization is reception_admin/admin
 * only (the controller RolesGuard is the boundary; RLS in migration 0008 is the
 * data-layer backstop). Locked rules:
 *   - DELETE = DEACTIVATE (active = false) — never a hard delete, because
 *     BOOKINGS.room_id references the row (D-1). Deactivation NEVER cascade-cancels
 *     future bookings (EDGE-1) — this service never reads or touches BOOKINGS.
 *   - Duplicate display names are allowed (EDGE-3) — no unique constraint; rows are
 *     id-distinct.
 *
 * Every mutation writes an AUDIT_LOG row with before/after (§M+2), in the SAME
 * transaction. The audit actor is the authenticated operator (principal.userId) —
 * never a client-supplied id. Rooms have NO category (AC-2).
 *
 * ROOMS is a GLOBAL reference table (not a per-mother tenant table) — the only
 * access boundary is the operator role (guard + RLS). Any authenticated user may
 * read the active set (booking form source, AC-5).
 */
@Injectable()
export class RoomsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-2 + EDGE-4. Create a room with active = true. Insert + room.created audit
   * are ONE transaction so an audit failure rolls back the create.
   */
  async create(input: CreateRoomRequest, operator: Principal): Promise<Room> {
    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(rooms)
        .values({ name: input.name.trim() })
        .returning();

      const room = row!;

      // §M+2 audit — actor = the operator; before = null, after = the new row.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'room.created',
        entity: 'rooms',
        entityId: room.id,
        before: null,
        after: this.auditSnapshot(room),
      });

      return room;
    });

    return this.toResponse(created);
  }

  /**
   * GET list. status=active (default) returns only active rows — the booking form
   * source (AC-5); inactive only inactive; all both. Ordered by name.
   */
  async list(status: ListStatus): Promise<ListRoomsResponse> {
    const where =
      status === 'all' ? undefined : eq(rooms.active, status === 'active');
    const results = await this.db
      .select()
      .from(rooms)
      .where(where)
      .orderBy(asc(rooms.name));
    return { rooms: results.map((r) => this.toResponse(r)) };
  }

  /**
   * AC-3. Edit the room name. Within ONE transaction: lock + read, diff, and if
   * changed, UPDATE + bump updated_at and write a room.updated AUDIT_LOG row with
   * before/after (§M+2). A no-op patch writes nothing. A missing id ⇒ 404.
   */
  async update(
    id: string,
    input: UpdateRoomRequest,
    operator: Principal,
  ): Promise<Room> {
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(rooms)
        .where(eq(rooms.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      const before: EditableRoomFields = { name: row.name };
      const after: EditableRoomFields = { name: input.name.trim() };

      const diff = diffRoomForAudit(before, after);

      // True no-op: nothing changed ⇒ no row write, no audit.
      if (diff.changedFields.length === 0) return row;

      const [next] = await tx
        .update(rooms)
        .set({ name: after.name, updatedAt: new Date() })
        .where(eq(rooms.id, id))
        .returning();

      // §M+2 audit — before/after limited to changed fields, actor = the operator.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'room.updated',
        entity: 'rooms',
        entityId: id,
        before: diff.before,
        after: diff.after,
      });

      return next!;
    });

    return this.toResponse(updated);
  }

  /**
   * AC-4 + D-1. Deactivate (soft-delete): set active = false; NEVER a physical
   * delete, so BOOKINGS keep their room_id. Does NOT cascade-cancel future
   * bookings (EDGE-1). Idempotent if already inactive. A missing id ⇒ 404.
   */
  async deactivate(id: string, operator: Principal): Promise<Room> {
    return this.setActive(id, false, 'room.deactivated', operator);
  }

  /**
   * AC-6. Reactivate: set active = true; write a room.reactivated audit (§M+2).
   * Idempotent if already active. A missing id ⇒ 404. The room reappears in the
   * bookable list.
   */
  async reactivate(id: string, operator: Principal): Promise<Room> {
    return this.setActive(id, true, 'room.reactivated', operator);
  }

  /**
   * Shared active-flag transition for (de)activate. Lock the row, no-op if already
   * at the target (idempotent — no duplicate audit), else flip + bump updated_at +
   * write the status-change audit in the SAME transaction.
   */
  private async setActive(
    id: string,
    target: boolean,
    action: 'room.deactivated' | 'room.reactivated',
    operator: Principal,
  ): Promise<Room> {
    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(rooms)
        .where(eq(rooms.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      // Idempotent: already at the target state ⇒ no write, no duplicate audit.
      if (row.active === target) return row;

      const [next] = await tx
        .update(rooms)
        .set({ active: target, updatedAt: new Date() })
        .where(eq(rooms.id, id))
        .returning();

      // §M+2 audit — status mutation (active → inactive / inactive → active).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action,
        entity: 'rooms',
        entityId: id,
        before: { active: row.active },
        after: { active: target },
      });

      return next!;
    });

    return this.toResponse(result);
  }

  /** Full row snapshot for a create audit (§M+2). Room data is non-sensitive. */
  private auditSnapshot(row: RoomRow): Record<string, unknown> {
    return { id: row.id, name: row.name, active: row.active };
  }

  private toResponse(row: RoomRow): Room {
    return {
      id: row.id,
      name: row.name,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
