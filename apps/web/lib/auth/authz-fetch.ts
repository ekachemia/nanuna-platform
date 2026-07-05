/**
 * Client-side enforcement behavior (us_role_access_control, ux.md §Enforcement
 * behavior). A thin fetch wrapper every authz-gated screen routes its API reads
 * through so a denial NEVER renders as a broken or half-populated screen:
 *
 *  - 401 { status: 'session_expired' } (EDGE-4) -> /login?expired=1 (return-to preserved)
 *  - 403 { status: 'forbidden' }        (AC-6/EDGE-1) -> /403
 *
 * It never paints tenant data on a denial and never branches on missing-vs-
 * forbidden (EDGE-1 — both are the same `forbidden`). The redirect is injected
 * so the same logic is unit-testable without a browser; in components, pass a
 * Next.js router push.
 */
import { parseAuthzError, type AuthzStatus } from '@nanuna/types';
import { buildExpiredLoginUrl } from './return-to';
import { createClient } from '../supabase/client';

/** Where an authz denial sends the user. */
export const FORBIDDEN_ROUTE = '/403';

/**
 * Best-effort current access token from the browser Supabase session (established
 * at login via supabase.auth.setSession). Returns null and NEVER throws, so SSR,
 * unit tests, and public (unauthenticated) calls simply proceed without a token.
 * The backend jwt-auth.guard reads it from the Authorization: Bearer header.
 */
async function currentAccessToken(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Merge an Authorization: Bearer header into init without clobbering an existing one. */
function withBearer(init: RequestInit | undefined, token: string): RequestInit {
  const headers = new Headers(init?.headers);
  if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  return { ...init, headers };
}

/** Thrown after the caller has been redirected; callers must stop rendering. */
export class AuthzRedirect extends Error {
  constructor(
    readonly status: AuthzStatus,
    readonly target: string,
  ) {
    super(`authz redirect: ${status} -> ${target}`);
    this.name = 'AuthzRedirect';
  }
}

export interface AuthzFetchDeps {
  /** Same signature as the global fetch. */
  fetch: typeof fetch;
  /** Navigate to an internal path (e.g. Next router.replace). */
  redirect: (target: string) => void;
  /** Current internal path, preserved as returnTo on session-expiry. */
  currentPath?: string | null;
}

/**
 * Resolve the redirect target for an authz status (pure — used by the wrapper
 * and directly testable).
 */
export function authzRedirectTarget(
  status: AuthzStatus,
  currentPath?: string | null,
): string {
  return status === 'session_expired'
    ? buildExpiredLoginUrl(currentPath ?? null)
    : FORBIDDEN_ROUTE;
}

/**
 * Fetch a guarded resource. On a 401/403 with a uniform authz body, redirect and
 * throw AuthzRedirect (caller stops). On success, return the Response untouched
 * so the caller parses its own data. Non-authz errors (5xx, network) are left to
 * the caller — this wrapper only owns the authz routing.
 */
export async function authzFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  deps: AuthzFetchDeps,
): Promise<Response> {
  // Call unbound: browsers throw "Illegal invocation" if the global fetch runs
  // with a non-window `this` (it would here, since fetch lives on the deps object).
  const doFetch = deps.fetch;
  // Attach the session bearer token so guarded endpoints authenticate. Without a
  // session (public call / SSR / tests) the request goes out unchanged.
  const token = await currentAccessToken();
  const res = await doFetch(input, token ? withBearer(init, token) : init);

  if (res.status === 401 || res.status === 403) {
    const authz = parseAuthzError(await safeJson(res));
    if (authz) {
      const target = authzRedirectTarget(authz.status, deps.currentPath);
      deps.redirect(target);
      throw new AuthzRedirect(authz.status, target);
    }
  }

  return res;
}

/** Parse JSON without throwing on an empty/non-JSON body. */
async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.clone().json();
  } catch {
    return null;
  }
}
