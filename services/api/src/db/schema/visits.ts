import { bigint, index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.js';

/**
 * public.visits — the §M VISITS spine (us_open_visit), owned by billing.
 *
 * One OPEN container per mother per arrival; every LINE_ITEM attaches to it and
 * it settles atomically at close. This module only OPENS a visit — close/settle
 * (us_close_visit) and line items (us_post_charges) are siblings.
 *
 * MUST match supabase/migrations/0009_visits.sql.
 *
 * The §M+3.2 golden race lives at the DATABASE: the partial-unique index
 * visits_one_open_per_mother on (mother_id) WHERE status='open' guarantees at
 * most one open visit per mother even under concurrency (AC-3, EDGE-1) — the
 * app never does a check-then-insert (D-2). Re-open is idempotent via
 * INSERT ... ON CONFLICT DO NOTHING + read-back (D-3).
 *
 * Money: total_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1) —
 * bigint, 0 at open, finalized at close (D-4). Matches services.price_gel /
 * (future) line_items.amount_gel across the money path.
 *
 * us_close_visit drives the spine through the §10 lifecycle open → closed →
 * settled and adds the settlement columns (payment_method/settled_at/settled_by).
 * MUST match supabase/migrations/0017_visit_close_settle.sql. 'payment_pending' is
 * RESERVED for Wave 2 (auto-charge-failed) and unused in MVP.
 */
export const visitStatus = pgEnum('visit_status', [
  'open',
  'payment_pending',
  'settled',
  'closed',
]);

/** Desk payment (MVP) vs wallet auto-charge (Wave 2); null until settled. */
export const paymentMethod = ['desk', 'wallet'] as const;
export type PaymentMethod = (typeof paymentMethod)[number];

export const visits = pgTable(
  'visits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** FK → public.users(id) (role=mother) — the §3 tenancy spine. */
    motherId: uuid('mother_id')
      .notNull()
      .references(() => users.id),
    /** enum open|payment_pending|settled; defaults 'open' at birth. */
    status: visitStatus('status').notNull().default('open'),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    /** FK → public.users(id) (operator); from the session, never client input (§3). */
    openedBy: uuid('opened_by')
      .notNull()
      .references(() => users.id),
    /** set at close (us_close_visit). */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id),
    /** integer minor units (tetri), GEL, VAT-inclusive (§M+1); 0 at open (D-4). */
    totalGel: bigint('total_gel', { mode: 'number' }).notNull().default(0),
    /** 'desk' (MVP mark-paid) | 'wallet' (Wave 2); null until settled (0017). */
    paymentMethod: text('payment_method'),
    /** set at the closed → settled transition (us_close_visit mark-paid, 0017). */
    settledAt: timestamp('settled_at', { withTimezone: true }),
    /** FK → public.users(id) — whoever marked it paid (mother or operator, 0017). */
    settledBy: uuid('settled_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // §M+3.2 — at most one OPEN visit per mother (the golden-race constraint).
    // Partial-unique: only rows WHERE status='open' participate, so
    // settled/payment_pending prior visits never block a fresh open (EDGE-2).
    oneOpenPerMother: uniqueIndex('visits_one_open_per_mother')
      .on(table.motherId)
      .where(sql`status = 'open'`),
    // Look up a mother's open/recent visit fast (reuse read-back, AC-2).
    motherStatusIdx: index('visits_mother_status_idx').on(table.motherId, table.status),
  }),
);

export type VisitRow = typeof visits.$inferSelect;
export type NewVisitRow = typeof visits.$inferInsert;
