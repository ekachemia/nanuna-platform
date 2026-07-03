import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.js';
import { children } from './children.js';

/**
 * public.custody_release_tokens — the mother app-confirm PIN/QR (us_child_release,
 * §M+3.5, D-1), owned by childcare. It is the ONLY authorization to release a child.
 *
 * MUST match supabase/migrations/0016_custody_release_tokens.sql.
 *
 * Mother-only release (§1 design fact): a child is released ONLY to the registered
 * mother. Release authorizes ONLY on a token where
 *   token.child_id  = custody.child_id  AND
 *   token.mother_id = custody.mother_id AND
 *   expires_at > now() AND consumed_at IS NULL.
 * No other path releases (AC-3); no operator override in v1 (D-4).
 *
 * Token security (threat model — the child is the highest-impact asset):
 *   - code_hash: the raw PIN/QR value is NEVER stored; compared by hash
 *     (constant-time in app). A DB leak yields no usable code.
 *   - consumed_at: single-use; stamped atomically on a successful release (EDGE-4).
 *   - expires_at: TTL (env RELEASE_TOKEN_TTL_SEC, default 300s); expired ⇒ refused.
 *   - (child_id, mother_id): the §M+3.5 binding a wrong-mother/wrong-child token
 *     fails on (EDGE-1).
 *
 * Issuance is OOS-4 (mother app); this story validates + consumes. Tokens are
 * service-role-only at the data layer (RLS enabled, no client policies — DROP-in
 * default-deny); the raw code never appears in logs/audit (§M+2 redaction).
 */
export const custodyReleaseTokens = pgTable(
  'custody_release_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** FK → public.children(id) — the child this confirm authorizes releasing. */
    childId: uuid('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    /** FK → public.users(id) (role=mother) — the §M+3.5 binding. */
    motherId: uuid('mother_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** hash of the raw PIN/QR value; the raw code is NEVER stored. */
    codeHash: text('code_hash').notNull(),
    /** TTL — refused at/after this instant (env RELEASE_TOKEN_TTL_SEC). */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** single-use; NULL while unconsumed, stamped atomically on release. */
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // token lookup on release (resolve presented code by its hash).
    hashIdx: index('idx_release_token_hash').on(table.codeHash),
    // fast "does this child have a live (unconsumed) token?" — partial index.
    activeIdx: index('idx_release_token_active')
      .on(table.childId)
      .where(sql`consumed_at IS NULL`),
  }),
);

export type CustodyReleaseTokenRow = typeof custodyReleaseTokens.$inferSelect;
export type NewCustodyReleaseTokenRow = typeof custodyReleaseTokens.$inferInsert;
