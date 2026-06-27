import { pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { customType } from 'drizzle-orm/pg-core';

/**
 * Postgres `user_role` enum — MUST match supabase/migrations/0001_init_identity.sql.
 * Mirrors UserRole in @nanuna/types.
 */
export const userRole = pgEnum('user_role', ['mother', 'reception_admin', 'nanuna', 'admin']);

/** citext is a Postgres extension type (case-insensitive text); model it as text in Drizzle. */
const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

/**
 * public.users — thin app mirror of auth.users (Supabase-managed).
 * Rows are created by the handle_new_user() trigger, NOT app-side inserts.
 * id === auth.users.id (FK ON DELETE CASCADE — enforced in the migration).
 * See stories/us_mother_signup/tech.md §Schema Changes.
 */
export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: citext('email').notNull().unique(),
  role: userRole('role').notNull().default('mother'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
