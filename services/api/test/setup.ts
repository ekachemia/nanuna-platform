// Vitest global setup — load services/api/.env so integration tests get the
// live dev Supabase + DATABASE_URL creds. Wired via vitest.config.ts setupFiles.
import 'dotenv/config';

// Constrain each test fork's drizzle pool so a single file's connections stay
// under the shared Supabase session-mode pooler cap (15). Files run one fork at a
// time (vitest.config.ts), so only one file's pools are ever live at once.
process.env.DB_POOL_MAX ??= '10';
