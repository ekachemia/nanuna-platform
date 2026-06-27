import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * public.audit_log — shared cross-cutting audit table (§M+2).
 * Service-role only (no client RLS policies). before/after are REDACTED
 * (never store passwords or tokens). See stories/us_mother_signup/tech.md.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** nullable for pre-auth events (e.g. signup before a session exists) */
    actorUserId: uuid('actor_user_id'),
    /** e.g. 'user.signup', 'user.email_verified' */
    action: text('action').notNull(),
    /** e.g. 'users' */
    entity: text('entity').notNull(),
    entityId: uuid('entity_id'),
    /** redacted snapshot (no passwords/tokens) */
    before: jsonb('before'),
    /** redacted snapshot (no passwords/tokens) */
    after: jsonb('after'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    entityIdx: index('audit_log_entity_idx').on(table.entity, table.entityId),
    createdAtIdx: index('audit_log_created_at_idx').on(table.createdAt),
  }),
);

export type AuditLogRow = typeof auditLog.$inferSelect;
export type NewAuditLogRow = typeof auditLog.$inferInsert;
