import { z } from 'zod';

/**
 * Typed contract for us_providers_rooms — ROOMS (see
 * stories/us_providers_rooms/tech.md §Typed Contract Slot).
 *
 * A room has ONLY a non-empty `name` — no category (AC-2). Duplicate display names
 * are ALLOWED (EDGE-3) — rooms are id-distinct; there is no unique constraint.
 * Only reception_admin/admin may create / edit / (de)activate a room (§3);
 * enforced by the controller RolesGuard, backed by RLS (migration 0008).
 */

export const ROOM_NAME_MAX = 200;

// POST /v1/scheduling/rooms --------------------------------------------------
// On any failure → 400 with field errors and NO rooms row (EDGE-4).
export const CreateRoomRequest = z.object({
  name: z.string().trim().min(1).max(ROOM_NAME_MAX), // EDGE-4 (blank rejected)
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequest>;

// PATCH /v1/scheduling/rooms/:id — single field, required.
export const UpdateRoomRequest = CreateRoomRequest;
export type UpdateRoomRequest = z.infer<typeof UpdateRoomRequest>;

/** Canonical read model (200/201). */
export interface Room {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /v1/scheduling/rooms?status=active|inactive|all (default active). */
export interface ListRoomsResponse {
  rooms: Room[];
}

/** The mutable (diffable) fields of a room, for an edit audit (AC-3). */
export type EditableRoomFields = {
  name: string;
};

export interface RoomUpdateDiff {
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/**
 * Field-level diff for a `room.updated` audit entry (§M+2). Only the fields that
 * ACTUALLY changed appear in before/after — room rows are non-sensitive reference
 * data so values are recorded verbatim (no redaction). An empty `changedFields`
 * means a true no-op: the service skips the update entirely (no row write, no
 * audit).
 */
export function diffRoomForAudit(
  before: EditableRoomFields,
  after: EditableRoomFields,
): RoomUpdateDiff {
  const fields: (keyof EditableRoomFields)[] = ['name'];
  const changedFields: string[] = [];
  const beforeOut: Record<string, unknown> = {};
  const afterOut: Record<string, unknown> = {};
  for (const f of fields) {
    if (before[f] !== after[f]) {
      changedFields.push(f);
      beforeOut[f] = before[f];
      afterOut[f] = after[f];
    }
  }
  return { changedFields, before: beforeOut, after: afterOut };
}
