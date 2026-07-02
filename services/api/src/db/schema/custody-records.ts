import {
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.js';
import { children } from './children.js';
import { visits } from './visits.js';

/**
 * public.custody_records — the §M CUSTODY_RECORDS table (us_child_checkin_assign),
 * owned by childcare. It is simultaneously the safety CHAIN OF CUSTODY and the
 * childcare BILLING METER (§1 design fact): check-in opens the row (this story);
 * release closes it and metering fills metered_minutes/billed_gel (siblings).
 *
 * MUST match supabase/migrations/0013_custody.sql.
 *
 * The two golden races both live at the DATABASE, not app logic:
 *   §M+3.3 custody integrity — the partial-UNIQUE index
 *     uniq_custody_in_care_per_child on (child_id) WHERE status='in_care'
 *     guarantees at most one `in_care` row per child, so a double check-in cannot
 *     create a duplicate even under concurrency (AC-4, EDGE-2, D-3).
 *   §M+3.6 ratio cap — enforced in-transaction by pg_advisory_xact_lock(nanuna)
 *     + COUNT + conditional insert; the (nanuna_id) WHERE status='in_care' partial
 *     index keeps that count fast (AC-3, EDGE-1, D-2).
 *
 * Tenancy (§3): mother_id is denormalized (resolved from children.mother_id) so
 * custody reads scope without a cross-service JOIN; visit_id is the mother's
 * single `open` visit (§6); nanuna_id is auto-assigned (D-1) — all server-resolved,
 * never client input.
 *
 * Money: billed_gel is set once at release (us_childcare_metering); currency is
 * GEL (§M+1). Null while in care.
 */
export const custodyStatus = pgEnum('custody_status', ['in_care', 'released']);

export const custodyRecords = pgTable(
  'custody_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** FK → public.children(id) — the child in care. */
    childId: uuid('child_id')
      .notNull()
      .references(() => children.id),
    /** FK → public.users(id) (role=mother); denorm from children.mother_id for §3 scoping. */
    motherId: uuid('mother_id')
      .notNull()
      .references(() => users.id),
    /** FK → public.visits(id) — the mother's single `open` visit (§6). */
    visitId: uuid('visit_id')
      .notNull()
      .references(() => visits.id),
    /** FK → public.users(id) (role=nanuna); auto-assigned under the ratio cap (D-1). */
    nanunaId: uuid('nanuna_id')
      .notNull()
      .references(() => users.id),
    /** authoritative meter start (§8); metering downstream computes from this. */
    checkInAt: timestamp('check_in_at', { withTimezone: true }).notNull().defaultNow(),
    /** null while in care; set at release (us_child_release). */
    checkOutAt: timestamp('check_out_at', { withTimezone: true }),
    /** enum in_care|released; defaults 'in_care' at check-in. */
    status: custodyStatus('status').notNull().default('in_care'),
    /** set once at release (us_childcare_metering). */
    meteredMinutes: integer('metered_minutes'),
    /** set once at release; currency GEL (§M+1). */
    billedGel: numeric('billed_gel', { precision: 10, scale: 2 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // §M+3.3 — at most one `in_care` row per child (the custody-integrity golden
    // race). Partial-unique: only in_care rows participate, so past released rows
    // never block a fresh check-in (AC-4, EDGE-2).
    oneInCarePerChild: uniqueIndex('uniq_custody_in_care_per_child')
      .on(table.childId)
      .where(sql`status = 'in_care'`),
    // §M+3.6 — fast ratio-cap count under the advisory lock (in_care per nanuna).
    inCarePerNanuna: index('idx_custody_in_care_per_nanuna')
      .on(table.nanunaId)
      .where(sql`status = 'in_care'`),
    // "any child still in_care on this visit?" for close-block (§10, us_close_visit).
    visitIdx: index('idx_custody_visit').on(table.visitId),
    // §3 scoping queries.
    motherIdx: index('idx_custody_mother').on(table.motherId),
  }),
);

export type CustodyRow = typeof custodyRecords.$inferSelect;
export type NewCustodyRow = typeof custodyRecords.$inferInsert;
