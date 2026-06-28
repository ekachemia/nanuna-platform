import { index, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * public.login_attempts — per-account login lockout counter (us_mother_login
 * AC-4 / EDGE-5). MUST match supabase/migrations/0004_login_attempts.sql.
 *
 * One row per user. Updated atomically under SELECT ... FOR UPDATE inside the
 * login transaction so concurrent failures lock at EXACTLY 5 (EDGE-5).
 * Service-role only (RLS denies all client access). See tech.md §Schema / D-2.
 */
export const loginAttempts = pgTable(
  'login_attempts',
  {
    /** PK + FK -> public.users.id (cascade). The lock target. */
    userId: uuid('user_id').primaryKey(),
    /** consecutive failures since last success/reset */
    failedCount: integer('failed_count').notNull().default(0),
    /** non-null + future ⇒ locked (AC-4); auto-unlocks when now() > locked_until */
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    /** diagnostics / future per-IP tuning (Q-2) */
    lastFailedAt: timestamp('last_failed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    lockedUntilIdx: index('login_attempts_locked_until_idx').on(table.lockedUntil),
  }),
);

export type LoginAttemptRow = typeof loginAttempts.$inferSelect;
export type NewLoginAttemptRow = typeof loginAttempts.$inferInsert;
