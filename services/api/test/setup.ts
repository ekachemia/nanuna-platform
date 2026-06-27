// Vitest global setup — load services/api/.env so integration tests get the
// live dev Supabase + DATABASE_URL creds. Wired via vitest.config.ts setupFiles.
import 'dotenv/config';
