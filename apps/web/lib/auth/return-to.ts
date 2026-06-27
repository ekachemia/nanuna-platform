/**
 * Return-to-route preservation for the Session-expired flow (ux.md: "a preserved
 * return destination so that, after re-login, the user is sent back to the route
 * they were on"). The destination is SANITIZED (ux.md Interaction Details:
 * "preserved destination is sanitized") to a same-origin internal path only — an
 * open redirect must never be possible, and after re-login authz still re-runs
 * (this only restores the path, it does not bypass AC-1..6 / EDGE-5).
 */

/** Query-param name carrying the preserved destination on /login. */
export const RETURN_TO_PARAM = 'returnTo';

/**
 * Sanitize a candidate return destination to a safe internal path.
 * Returns null for anything that isn't a single-leading-slash relative path
 * (rejects absolute URLs, protocol-relative `//host`, and the login route itself
 * to avoid a redirect loop).
 */
export function sanitizeReturnTo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Must be a relative path rooted at "/", but not protocol-relative "//".
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  // Reject backslash tricks and any embedded scheme.
  if (raw.includes('\\') || /^\/+[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  // Never loop back to the login surface.
  const path = raw.split('?')[0]?.split('#')[0] ?? '';
  if (path === '/login') return null;
  return raw;
}

/**
 * Build the Session-expired redirect target for a denied route (EDGE-4).
 * Carries `expired=1` (drives the banner) and the sanitized return path.
 */
export function buildExpiredLoginUrl(currentPath: string | null | undefined): string {
  const safe = sanitizeReturnTo(currentPath ?? null);
  const params = new URLSearchParams({ expired: '1' });
  if (safe) params.set(RETURN_TO_PARAM, safe);
  return `/login?${params.toString()}`;
}
