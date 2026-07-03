import {
  bigint,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { visits } from './visits.js';
import { users } from './users.js';

/**
 * public.line_items — the §M LINE_ITEMS table (us_post_charges), owned by billing.
 *
 * The single attach point where all four LINE_ITEMS.type values land on the one
 * open VISIT (§1, §9): reception-posted cafe/retail plus event-driven service
 * (scheduling.booking.done) and childcare (childcare.custody.released).
 *
 * MUST match supabase/migrations/0014_line_items.sql.
 *
 * Two design rules carry the weight:
 *   - amount_gel is SNAPSHOTTED at posting time (D-3): the per-row total (price *
 *     quantity) captured in tetri when posted, NEVER recomputed from the live
 *     catalog. A later catalog price edit can never re-price a posted tab (RISK-1,
 *     non-retroactive pricing).
 *   - event-driven charges are DE-DUPED on (visit_id, source_ref) via the
 *     partial-unique index line_items_event_dedupe (types service/childcare only):
 *     a redelivered event conflicts and the ON CONFLICT DO NOTHING insert is a
 *     clean no-op — no second row, no second audit (EDGE-2, §M+3.4). Cafe/retail
 *     rows are excluded from the predicate, so two coffees are two rows.
 *
 * source_ref is a plain uuid (booking_id / custody_id / catalog_item_id) — NOT a
 * FK, since it points across producer domains (bookings land later) and at a
 * soft-deletable catalog item.
 *
 * Money: amount_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1) —
 * bigint, CHECK > 0. Matches visits.total_gel / catalog_items.price_gel.
 */
export const lineItemType = pgEnum('line_item_type', ['service', 'childcare', 'cafe', 'retail']);

export const lineItems = pgTable(
  'line_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** FK → public.visits(id) — the §1 spine every charge accrues to. */
    visitId: uuid('visit_id')
      .notNull()
      .references(() => visits.id),
    /** enum service|childcare|cafe|retail. */
    type: lineItemType('type').notNull(),
    /** booking_id | custody_id | catalog_item_id — plain uuid, not a FK. */
    sourceRef: uuid('source_ref'),
    /** item/charge description; non-blank (CHECK in the migration). */
    description: text('description').notNull(),
    /** cafe/retail qty (D-5); 1 for event-driven. CHECK > 0. */
    quantity: integer('quantity').notNull().default(1),
    /**
     * integer minor units (tetri), GEL, VAT-inclusive (§M+1); per-row total
     * (price * quantity), SNAPSHOTTED at post (D-3). CHECK > 0.
     */
    amountGel: bigint('amount_gel', { mode: 'number' }).notNull(),
    /** set by us_void_line_item — the pre-settlement soft-void mark (D-2). */
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidedBy: uuid('voided_by').references(() => users.id),
    /**
     * required reason captured at void time (us_void_line_item, §M+2 audit "why").
     * NULL while the row is a live charge; a voided row always carries one (DB
     * CHECK line_items_void_reason_ck + Zod non-empty gate). See migration 0019.
     */
    voidReason: text('void_reason'),
    /** operator who posted (session id); null for system-posted event charges. */
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // EDGE-2 / §M+3.4 — event-driven exactly-once de-dupe. Partial-unique: only
    // service/childcare rows participate, so cafe/retail repeats are allowed.
    eventDedupe: uniqueIndex('line_items_event_dedupe')
      .on(table.visitId, table.sourceRef)
      .where(sql`type IN ('service', 'childcare')`),
    // the non-voided sum at close (us_close_visit) + live tab display.
    nonVoidedIdx: index('line_items_non_voided_idx')
      .on(table.visitId)
      .where(sql`voided_at IS NULL`),
    // list all line items on a visit (the tab).
    visitIdx: index('line_items_visit_idx').on(table.visitId),
  }),
);

export type LineItemRow = typeof lineItems.$inferSelect;
export type NewLineItemRow = typeof lineItems.$inferInsert;
