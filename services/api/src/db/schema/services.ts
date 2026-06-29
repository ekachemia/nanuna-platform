import { bigint, boolean, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * public.services — the treatment catalog (§M SERVICES), owned by scheduling.
 * See stories/us_service_catalog/tech.md §Schema Changes.
 *
 * Every booking selects from this catalog; the active set is what the booking
 * form offers (AC-4). Two locked rules govern it:
 *   - DELETE = DEACTIVATE (`active = false`) — never a hard delete, because
 *     BOOKINGS.service_id references the row (D-1, EDGE-3). Inactive rows keep
 *     their id and stay referenceable by historical bookings.
 *   - Catalog edits NEVER re-price existing bookings (D-2) — the `service`
 *     LINE_ITEM is priced at render by billing, not the live catalog.
 *
 * Money: price_gel is stored as INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive
 * (§M+1) — the architecture-wide money model (billing.md, us_cafe_retail_catalog
 * D-4). bigint avoids float rounding across the money path and matches
 * visits.total_gel / line_items.amount_gel / catalog_items.price_gel. Authorization
 * is reception_admin/admin only via the §3 guard, backed by RLS (migration 0007).
 */
export const serviceCategory = pgEnum('service_category', ['hair', 'nail', 'facial', 'wellness']);

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** non-blank; trimmed (CHECK in the migration). */
    name: text('name').notNull(),
    /** enum hair|nail|facial|wellness (DB enum + Zod, EDGE-1). */
    category: serviceCategory('category').notNull(),
    /** hint only (§5); seeds the booking form, never fixes a slot. CHECK > 0. */
    defaultDurationMin: integer('default_duration_min').notNull(),
    /** integer minor units (tetri), GEL, VAT-inclusive (§M+1). CHECK > 0. */
    priceGel: bigint('price_gel', { mode: 'number' }).notNull(),
    /** soft-delete flag (D-1); inactive rows stay referenceable by BOOKINGS. */
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // filter the bookable set (AC-4) fast.
    activeIdx: index('services_active_idx').on(table.active),
    // category filtering in the catalog/booking UI.
    categoryIdx: index('services_category_idx').on(table.category),
  }),
);

export type ServiceRow = typeof services.$inferSelect;
export type NewServiceRow = typeof services.$inferInsert;
