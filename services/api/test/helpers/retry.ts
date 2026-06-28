/**
 * Retry-with-backoff for the few REAL Supabase-auth integration tests.
 *
 * Live GoTrue rate-limits (HTTP 429 / "rate limit exceeded") under bursty test
 * traffic, which is the root cause of the flaky auth tests. Logic-level tests
 * use the in-memory fake (no network); the 1–2 tests that MUST hit real GoTrue
 * wrap each auth call in this helper so a transient 429 backs off and retries
 * instead of failing the run.
 */

const RATE_LIMIT = /rate limit|too many requests|429/i;

function isRateLimited(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { status?: number; message?: string };
  if (anyErr.status === 429) return true;
  return Boolean(anyErr.message && RATE_LIMIT.test(anyErr.message));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run `fn`; if it throws OR returns a `{ error }` whose error looks like a rate
 * limit, back off (250ms, 500ms, 1s, …) and retry up to `attempts` times.
 */
export async function withAuthRetry<T>(
  fn: () => Promise<T>,
  attempts = 5,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const result = await fn();
      const maybe = result as { error?: unknown };
      if (maybe && typeof maybe === 'object' && 'error' in maybe && isRateLimited(maybe.error)) {
        lastErr = maybe.error;
        await sleep(250 * 2 ** i);
        continue;
      }
      return result;
    } catch (err) {
      lastErr = err;
      if (!isRateLimited(err) || i === attempts - 1) throw err;
      await sleep(250 * 2 ** i);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`auth retry exhausted: ${String(lastErr)}`);
}
