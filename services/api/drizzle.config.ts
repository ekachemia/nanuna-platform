import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit only GENERATES SQL from the schema into supabase/migrations/.
 * Migrations are APPLIED by `supabase db reset` (which reads that same folder),
 * NOT by drizzle-kit migrate — Supabase owns the migration runner so the
 * auth.users trigger + RLS in 0001_init_identity.sql apply in the right order.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: '../../supabase/migrations',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:54322/postgres',
  },
  verbose: true,
  strict: true,
});
