import { bigint, index, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { services } from './services.js';
import { providers } from './providers.js';
import { rooms } from './rooms.js';
import { visits } from './visits.js';

/**
 * public.bookings — the §M BOOKINGS spine (us_book_appointment), owned by
 * scheduling. See stories/us_book_appointment/tech.md §Schema Changes.
 *
 * MUST match supabase/migrations/0011_bookings.sql.
 *
 * The whole story turns on the §M+3.1 no-double-book golden race: NO two bookings
 * may overlap on the same provider OR the same room for overlapping windows. That
 * guarantee lives at the DATABASE, not in app logic (D-2) — two Postgres EXCLUDE
 * constraints (via btree_gist), each PARTIAL on status IN ('booked','in_progress',
 * 'done') so cancelled/no_show never block (AC-2), over HALF-OPEN
 * tstzrange(start_at, end_at, '[)') so adjacent bookings do NOT overlap (EDGE-4).
 * drizzle-kit cannot express EXCLUDE natively, so the two constraints + the
 * end_at>start_at CHECK + RLS live as hand-written SQL in the migration (D-3);
 * this Drizzle model declares only the columns + the supporting btree indexes.
 *
 * mother_id is the §3 tenancy spine — ALWAYS session-derived, never client input
 * (AC-6). service_id/provider_id/room_id must be active=true at insert (EDGE-2,
 * enforced in the service). visit_id is NULL on create, set at arrival (§6).
 *
 * Money: there is NO money column on a booking in v1 — the fee/charge is billing's
 * (§M+1). cancellation_fee_gel (tetri, nullable) is reserved for
 * us_cancel_reschedule; it is NULL on create here.
 */
export const bookingType = pgEnum('booking_type', ['appointment', 'walk_in']);
export const bookingStatus = pgEnum('booking_status', [
  'booked',
  'in_progress',
  'done',
  'cancelled',
  'no_show',
]);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** FK → public.users(id) (role=mother) — the §3 tenancy spine; session-derived (AC-6). */
    motherId: uuid('mother_id')
      .notNull()
      .references(() => users.id),
    /** FK → public.services(id) — must be active=true at insert (EDGE-2). */
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id),
    /** FK → public.providers(id) — must be active=true at insert (EDGE-2); an EXCLUDE key. */
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id),
    /** FK → public.rooms(id) — must be active=true at insert (EDGE-2); an EXCLUDE key. */
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id),
    /** FK → public.visits(id); NULL on create, set at arrival (§6). */
    visitId: uuid('visit_id').references(() => visits.id),
    /** enum appointment|walk_in; 'appointment' here. */
    type: bookingType('type').notNull().default('appointment'),
    /** the chosen window start; horizon/lead validated app-side (D-1, AC-4). */
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    /** the chosen window end; CHECK end_at>start_at in the migration (EDGE-3). */
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    /** enum booked|in_progress|done|cancelled|no_show; defaults 'booked' at birth. */
    status: bookingStatus('status').notNull().default('booked'),
    /** integer minor units (tetri), GEL (§M+1); NULL here, set by us_cancel_reschedule. */
    cancellationFeeGel: bigint('cancellation_fee_gel', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // a mother's own bookings list, most-recent-window first (AC-6).
    motherStartIdx: index('bookings_mother_start_idx').on(table.motherId, table.startAt),
    // filter active vs terminal in advisory availability reads.
    statusIdx: index('bookings_status_idx').on(table.status),
    // NOTE: the two gist EXCLUDE constraints (provider/room overlap, §M+3.1) live
    // ONLY in the migration — drizzle-kit cannot express EXCLUDE (D-3).
  }),
);

export type BookingRow = typeof bookings.$inferSelect;
export type NewBookingRow = typeof bookings.$inferInsert;
