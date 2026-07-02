import { bigint, boolean, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * public.catalog_items — the café/retail SKU price list (§M CATALOG_ITEMS),
 * owned by billing. See stories/us_cafe_retail_catalog/tech.md §Schema Changes.
 *
 * Reception posts these un-scheduled priced SKUs straight to a tab (§9); the
 * active set is what the us_post_charges picker offers (AC-4). Two locked rules
 * govern it:
 *   - DELETE = DEACTIVATE (`active = false`) — never a hard delete, because
 *     LINE_ITEMS.source_ref references the row (D-2, EDGE-1). Inactive rows keep
 *     their id and stay referenceable by historical line items.
 *   - Price edits are NON-RETROACTIVE (D-3) — already-posted line_items keep the
 *     amount_gel snapshotted at post time (enforced in us_post_charges, not here).
 *
 * Money: price_gel is stored as INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive
 * (§M+1, D-4) — the architecture-wide money model. bigint avoids float rounding
 * across the money path and matches visits.total_gel / line_items.amount_gel /
 * services.price_gel. Authorization is reception_admin/admin only via the §3
 * guard, backed by RLS (migration 0012).
 */
export const catalogKind = pgEnum('catalog_kind', ['cafe', 'retail']);

export const catalogItems = pgTable(
  'catalog_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** enum cafe|retail (DB enum + Zod, EDGE-4). */
    kind: catalogKind('kind').notNull(),
    /** non-blank; trimmed (CHECK in the migration). */
    name: text('name').notNull(),
    /** integer minor units (tetri), GEL, VAT-inclusive (§M+1). CHECK > 0. */
    priceGel: bigint('price_gel', { mode: 'number' }).notNull(),
    /** soft-delete flag (D-2); inactive rows stay referenceable by LINE_ITEMS. */
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // the us_post_charges picker filters active items by kind (AC-4).
    activeKindIdx: index('catalog_items_active_kind_idx').on(table.active, table.kind),
  }),
);

export type CatalogItemRow = typeof catalogItems.$inferSelect;
export type NewCatalogItemRow = typeof catalogItems.$inferInsert;
