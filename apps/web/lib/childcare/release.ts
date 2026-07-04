/**
 * FE binding for release-to-the-registered-mother (us_child_release) against the
 * MERGED backend childcare release surface
 * (services/api/src/modules/childcare/dto/release.dto.ts +
 *  childcare-release.controller.ts):
 *
 *   POST /v1/childcare/release  { childId, confirmToken }   (reception_admin/nanuna, RolesGuard)
 *     -> 200 { result: ReleaseResult }
 *          released         (AC-1/AC-2/AC-4 — record closed, check_out_at stamped, metering triggered)
 *          already_released (EDGE-2 concurrent loser / EDGE-3 idempotent — no second check-out)
 *          refused          (AC-3 / EDGE-1 / EDGE-4 — NEUTRAL, non-disclosing)
 *
 * The controller ALWAYS answers 200: a refusal is a business outcome, not an HTTP
 * error, and is deliberately non-disclosing — it never echoes the token, names the
 * mother, or reveals which check failed (§M+3.5, tech.md D-5). A child is released
 * ONLY on a mother confirm token bound to that child's registered mother_id; there
 * is no other path (AC-3) and no operator override in v1 (D-4).
 *
 * Contract shapes mirror the backend DTO verbatim so the FE never invents a field
 * or status the server cannot emit. Only `childId` + `confirmToken` travel on the
 * wire — the mother_id is resolved server-side from the in_care custody record
 * (§3, tech.md); the FE never sends it.
 *
 * Pure, dependency-light helpers so the contract mapping is unit-testable without a
 * browser (vitest env is node). UI lives in the /console/childcare/release route
 * components, which drive these.
 *
 * The operator write routes through authzFetch so a non-operator (401/403)
 * redirects rather than ever painting a result (threat model UI gate; the backend
 * RolesGuard + RLS remain the real enforcement).
 */

import { AuthzRedirect, authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror dto/release.dto.ts verbatim) ---------------------

/**
 * Release outcome (tech.md Typed Contract Slot). The refusal is deliberately
 * NEUTRAL — it carries no reason, no mother name, no correct code, and no hint of
 * which check failed (EDGE-1, D-5). The FE has nothing to disclose at the desk.
 */
export type ReleaseResult =
  | { status: "released"; custodyId: string; childId: string; checkOutAt: string }
  | { status: "already_released"; childId: string } // EDGE-2 loser / EDGE-3 idempotent
  | { status: "refused" }; // AC-3 / EDGE-1 / EDGE-4 — neutral, non-disclosing

export interface ReleaseResponse {
  result: ReleaseResult;
}

// --- Client guard (blank / too-short token cannot be submitted) --------------

/** i18n key for the token error. `null` ⇒ ok to submit. */
export type ReleaseTokenError = "release.error.tokenRequired";

/** The backend Zod contract requires confirmToken.min(4). */
const MIN_TOKEN_LEN = 4;

/**
 * Guard the captured confirm token before any request. Matches the backend
 * `confirmToken.min(4)` contract so a blank or obviously-incomplete token never
 * fires a needless refusal round-trip. It NEVER checks the token against a correct
 * value — it only confirms the field is non-blank and long enough to be a real
 * token. Returns null when the token is submittable.
 */
export function validateConfirmToken(token: string): ReleaseTokenError | null {
  return token.trim().length >= MIN_TOKEN_LEN ? null : "release.error.tokenRequired";
}

// --- Submit -------------------------------------------------------------------

/**
 * Release outcome:
 *  - `ok`    — the server returned a neutral result union (released /
 *              already_released / refused). The caller reads `result.status` and
 *              renders the matching screen. A `refused` is an EXPECTED outcome
 *              (not an error) and must render the neutral mismatch block.
 *  - `error` — an FE-only transport fault (5xx / network / malformed body). A
 *              401/403 never reaches here — authzFetch redirects (and throws
 *              AuthzRedirect) before this resolves, so a denial is never painted.
 *
 * The token is NEVER carried back on the outcome (no client disclosure surface).
 */
export type ReleaseOutcome =
  | { status: "ok"; result: ReleaseResult }
  | { status: "error" };

/** Narrow an unknown body to a ReleaseResponse with a KNOWN result status. */
function parseReleaseResponse(body: unknown): ReleaseResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as { result?: unknown };
  if (typeof b.result !== "object" || b.result === null) return null;
  const status = (b.result as { status?: unknown }).status;
  if (status === "released" || status === "already_released" || status === "refused") {
    return body as ReleaseResponse;
  }
  return null; // unknown status ⇒ treat as error; the FE never guesses.
}

export async function submitRelease(
  childId: string,
  confirmToken: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ReleaseOutcome> {
  try {
    const res = await authzFetch(
      `${deps.apiBase}/v1/childcare/release`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        // §3 — only childId + the mother's confirm token; mother_id is server-resolved.
        body: JSON.stringify({ childId, confirmToken: confirmToken.trim() }),
      },
      deps.authz,
    );

    if (!res.ok) return { status: "error" };

    const response = parseReleaseResponse(await safeJson(res));
    return response ? { status: "ok", result: response.result } : { status: "error" };
  } catch (err) {
    // On a 401/403 authzFetch has already redirected and thrown AuthzRedirect —
    // rethrow it so the component stops rendering and never paints a result. Any
    // other fault (network/transport) maps to the neutral `error` state.
    if (err instanceof AuthzRedirect) throw err;
    return { status: "error" };
  }
}

/** Parse JSON without throwing on an empty/non-JSON body. */
async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}
