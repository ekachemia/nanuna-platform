import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.js';

/**
 * public.children — source-of-truth child profile (§M CHILDREN), owned by a
 * mother. See stories/us_create_child_profile/tech.md §Schema Changes.
 *
 * Ownership spine (§3): mother_id FK → public.users.id, ALWAYS derived from the
 * session (auth.uid()), never from the request body. RLS (migration 0006) backs
 * the application guard: a mother reads/writes only her own rows.
 *
 * Sensitive child health data — allergies, medical_notes, photo_url — is stored
 * as given but REDACTED in every AUDIT_LOG entry (§M+2). photo_url holds a private
 * Supabase Storage object PATH (bucket child-photos), never bytes/public URL.
 */
export const children = pgTable(
  'children',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** §3 ownership spine — FK → public.users.id (ON DELETE RESTRICT in the migration). */
    motherId: uuid('mother_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** non-blank; NOT unique (EDGE-2 — a mother may have two children with the same name). */
    name: text('name').notNull(),
    /** past + plausible (CHECK in the migration: ≤ current_date AND ≥ current_date - 18y). */
    dateOfBirth: date('date_of_birth').notNull(),
    /** sensitive; length ≤ 2000 (CHECK in the migration). */
    allergies: text('allergies'),
    /** sensitive; length ≤ 2000 (CHECK in the migration). */
    medicalNotes: text('medical_notes'),
    /** length ≤ 2000 (CHECK in the migration). */
    specialNeeds: text('special_needs'),
    /** length ≤ 2000 (CHECK in the migration). */
    preferences: text('preferences'),
    /** sensitive; Storage object path only (private child-photos bucket). */
    photoUrl: text('photo_url'),
    /** reserved — set by us_edit_child_profile; null at create. */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    motherIdx: index('children_mother_id_idx').on(table.motherId),
    // active-children list (used now; consumed by us_edit_child_profile AC-4).
    motherActiveIdx: index('children_mother_active_idx')
      .on(table.motherId)
      .where(sql`${table.archivedAt} is null`),
  }),
);

export type ChildRow = typeof children.$inferSelect;
export type NewChildRow = typeof children.$inferInsert;
