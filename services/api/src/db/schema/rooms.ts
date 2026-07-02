import { boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * public.rooms — bookable space resources (§M ROOMS), owned by scheduling.
 * See stories/us_providers_rooms/tech.md §Schema Changes.
 *
 * Rooms are one of the two resources the no-double-book exclusion constraints
 * (§M+3.1) check against in the booking stories (AC-5). Unlike providers, a room
 * has NO category (AC-2). Locked rules:
 *   - DELETE = DEACTIVATE (`active = false`) — never a hard delete, because
 *     BOOKINGS.room_id references the row (D-1). Inactive rows keep their id and
 *     stay referenceable by historical bookings.
 *   - Duplicate display names are ALLOWED — resources are id-distinct; there is
 *     NO unique constraint on `name` (EDGE-3, D-3). Availability math keys on id.
 *
 * Authorization is reception_admin/admin only via the §3 guard, backed by RLS
 * (migration 0008).
 */
export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** non-blank; trimmed (CHECK in the migration). NOT unique (EDGE-3). */
    name: text('name').notNull(),
    /** soft-delete flag (D-1); inactive rows stay referenceable by BOOKINGS. */
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // filter the bookable resource set (AC-5) fast.
    activeIdx: index('rooms_active_idx').on(table.active),
  }),
);

export type RoomRow = typeof rooms.$inferSelect;
export type NewRoomRow = typeof rooms.$inferInsert;
