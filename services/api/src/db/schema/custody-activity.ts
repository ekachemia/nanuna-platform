import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { children } from './children.js';
import { custodyRecords } from './custody-records.js';

/**
 * public.custody_activity — the per-child care-notes feed (us_nanuna_dashboard,
 * resolves spec Q-2 as D-3). A dedicated, queryable care feed the caregiver reads
 * back (the recent-entries list) — NOT public.audit_log, which is the append-only
 * safety/compliance trail. Each activity entry ALSO writes an audit_log row
 * (childcare.activity_logged, §M+2), so the safety trail is unaffected.
 *
 * MUST match supabase/migrations/0020_custody_activity.sql.
 *
 * Scoping (§3/§7): nanuna_id is the AUTHOR = the session id (auth.uid()), never
 * client input. custody_id ties the note to the exact in_care assignment it was
 * logged under. RLS (the migration) backstops the app guard: a nanuna may
 * SELECT/INSERT only rows where nanuna_id = auth.uid() AND the child is currently
 * in her care (an in_care custody_records row assigned to her).
 */
export const custodyActivity = pgTable(
  'custody_activity',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** FK → public.children(id) — the child the note is about. */
    childId: uuid('child_id')
      .notNull()
      .references(() => children.id),
    /** FK → public.custody_records(id) — the assignment the note was logged under. */
    custodyId: uuid('custody_id')
      .notNull()
      .references(() => custodyRecords.id),
    /** FK → public.users(id) (role=nanuna) — the author = the session id (§3). */
    nanunaId: uuid('nanuna_id')
      .notNull()
      .references(() => users.id),
    /** free-text; non-empty (CHECK in the migration). v1 keeps it simple (D-5). */
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // recent-entries list per child (newest first).
    childRecentIdx: index('idx_activity_child_recent').on(table.childId, table.createdAt.desc()),
    // author scoping.
    authorIdx: index('idx_activity_author').on(table.nanunaId),
  }),
);

export type CustodyActivityRow = typeof custodyActivity.$inferSelect;
export type NewCustodyActivityRow = typeof custodyActivity.$inferInsert;
