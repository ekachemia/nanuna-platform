import { boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { serviceCategory } from './services.js';

/**
 * public.providers — bookable treatment-staff resources (§M PROVIDERS), owned by
 * scheduling. See stories/us_providers_rooms/tech.md §Schema Changes.
 *
 * Providers have NO logins in v1 (§3) — they are pure resources reception manages;
 * they are one of the two resources the no-double-book exclusion constraints
 * (§M+3.1) check against in the booking stories (AC-5). Locked rules:
 *   - DELETE = DEACTIVATE (`active = false`) — never a hard delete, because
 *     BOOKINGS.provider_id references the row (D-1). Inactive rows keep their id
 *     and stay referenceable by historical bookings.
 *   - Duplicate display names are ALLOWED — resources are id-distinct; there is
 *     NO unique constraint on `name` (EDGE-3, D-3). Availability math keys on id.
 *
 * `category` reuses the shared service_category enum (D-2) — descriptive metadata
 * in v1 (no provider↔service enforcement, Q-1 / OOS-2). Authorization is
 * reception_admin/admin only via the §3 guard, backed by RLS (migration 0008).
 */
export const providers = pgTable(
  'providers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** non-blank; trimmed (CHECK in the migration). NOT unique (EDGE-3). */
    name: text('name').notNull(),
    /** enum hair|nail|facial|wellness (shared with services, D-2); metadata only (Q-1). */
    category: serviceCategory('category').notNull(),
    /** soft-delete flag (D-1); inactive rows stay referenceable by BOOKINGS. */
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // filter the bookable resource set (AC-5) fast.
    activeIdx: index('providers_active_idx').on(table.active),
  }),
);

export type ProviderRow = typeof providers.$inferSelect;
export type NewProviderRow = typeof providers.$inferInsert;
