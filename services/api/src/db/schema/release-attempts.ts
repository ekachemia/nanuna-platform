import { index, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * public.release_attempts — per-(child, operator) failed-release lockout counter
 * (us_child_release SEC-1, security round 1). MUST match
 * supabase/migrations/0023_release_attempts.sql.
 *
 * The mother confirm token is a short desk PIN (min length 4) and is
 * brute-forceable per child within/across TTL windows. The threat model
 * (tech.md §Threat Model "Controls required") mandates a rate-limit + lockout on
 * repeated failed tokens per child/operator. This table is that counter, updated
 * atomically (same shape as public.login_attempts) so the lock engages at EXACTLY
 * the threshold even under concurrent failed attempts.
 *
 * Service-role only (RLS denies all client access) — the lockout state must never
 * be an oracle for how many guesses remain.
 */
export const releaseAttempts = pgTable(
  'release_attempts',
  {
    /** FK → public.children(id) — the child the attempts targeted. */
    childId: uuid('child_id').notNull(),
    /** FK → public.users(id) — the operator who submitted the attempts (§3). */
    operatorId: uuid('operator_id').notNull(),
    /** consecutive failed release attempts since last success/reset */
    failedCount: integer('failed_count').notNull().default(0),
    /** non-null + future ⇒ locked; auto-unlocks when now() > locked_until */
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    /** diagnostics / future tuning */
    lastFailedAt: timestamp('last_failed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    lockedUntilIdx: index('release_attempts_locked_until_idx').on(table.lockedUntil),
  }),
);

export type ReleaseAttemptRow = typeof releaseAttempts.$inferSelect;
export type NewReleaseAttemptRow = typeof releaseAttempts.$inferInsert;
