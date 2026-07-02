/**
 * FE binding for child check-in & Nanuna assignment (us_child_checkin_assign)
 * against the MERGED backend childcare surface
 * (services/api/src/modules/childcare/dto/checkin.dto.ts + childcare.controller.ts):
 *
 *   POST /v1/childcare/checkin  { childIds }   (reception_admin/nanuna, RolesGuard)
 *     -> 200 { visitId, results: CheckinChildResult[] }   (AC-1..AC-5)
 *     -> 409 { status: 'no_open_visit' }                  (EDGE-3, whole-request refusal)
 *
 * Contract shapes mirror the backend DTO verbatim so the FE never invents a field
 * or status the server cannot emit. Only `childIds` travels on the wire — the
 * mother_id, the mother's open visit_id, and the auto-assigned nanuna_id are ALL
 * resolved server-side (§3, tech.md D-1); the FE never sends them and reception
 * never picks the caregiver.
 *
 * Each child resolves INDEPENDENTLY (AC-5): the 200 body is a per-child result
 * array — a partial block of one child does not fail the others, so there is no
 * single win/lose HTTP status for a multi-child batch. The ratio-cap race
 * (EDGE-1), the double check-in (EDGE-2/AC-4) and the no-caregiver block (AC-3/
 * EDGE-4) are all authoritative at the DB (tech.md §Proposed Approach); the FE
 * only surfaces whichever per-child outcome the server returns.
 *
 * Pure, dependency-light helpers so the contract mapping + result partitioning
 * are unit-testable without a browser (vitest env is node). UI lives in the
 * /console/childcare/checkin route components, which drive these.
 *
 * The operator write routes through authzFetch so a non-operator (401/403)
 * redirects rather than ever painting a result (threat model UI gate; the backend
 * RolesGuard + RLS remain the real enforcement).
 */

import { AuthzRedirect, authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror dto/checkin.dto.ts verbatim) ---------------------

/** Per-child outcome; AC-5 — children resolve independently. */
export type CheckinChildResult =
  | {
      childId: string;
      status: "checked_in";
      custodyId: string;
      nanunaId: string;
      checkInAt: string;
    }
  | { childId: string; status: "already_in_care" } // AC-4 / EDGE-2
  | { childId: string; status: "ratio_cap_reached" } // AC-3 / EDGE-1 loser / EDGE-4
  | { childId: string; status: "child_archived" } // archived child rejected
  | { childId: string; status: "not_found" }; // no such child under this mother

export interface CheckinResponse {
  visitId: string;
  results: CheckinChildResult[];
}

/** A blocked (non-checked-in) per-child outcome — drives the result UI's warning rows. */
export type BlockedResult = Exclude<CheckinChildResult, { status: "checked_in" }>;
/** A successful per-child outcome — drives the in-care confirmation rows. */
export type CheckedInResult = Extract<CheckinChildResult, { status: "checked_in" }>;

// --- Client guard (empty selection cannot be submitted) ----------------------

/** i18n key for the selection error. `null` ⇒ ok to submit. */
export type CheckinSelectionError = "checkin.error.noneSelected";

/**
 * Guard the operator's selection before any request. The backend Zod contract
 * (`childIds` min 1) is authoritative; matching it here avoids a needless 4xx and
 * keeps the sticky "Check in" button honest. Returns null when at least one child
 * is selected.
 */
export function validateChildIds(childIds: string[]): CheckinSelectionError | null {
  return childIds.length === 0 ? "checkin.error.noneSelected" : null;
}

// --- Result partitioning (assigned vs blocked; whole-screen block detection) --

/** Split a result array into the checked-in rows and the blocked rows (AC-5 UI). */
export function partitionResults(results: CheckinChildResult[]): {
  checkedIn: CheckedInResult[];
  blocked: BlockedResult[];
} {
  const checkedIn: CheckedInResult[] = [];
  const blocked: BlockedResult[] = [];
  for (const r of results) {
    if (r.status === "checked_in") checkedIn.push(r);
    else blocked.push(r);
  }
  return { checkedIn, blocked };
}

/**
 * True only when EVERY child was blocked by the ratio cap and none was checked in
 * — the whole-screen "No caregiver available" block (AC-3 / EDGE-4, ux Ratio-cap /
 * no-caregiver block). A batch that also carries other outcomes (already_in_care,
 * child_archived, not_found, or any success) is NOT this whole-screen state — it
 * shows the itemized per-child result list instead (AC-5), so a single
 * already-in-care child surfaces its own inline outcome, not the cap block. An
 * empty batch is never the cap block.
 */
export function allBlocked(results: CheckinChildResult[]): boolean {
  return results.length > 0 && results.every((r) => r.status === "ratio_cap_reached");
}

// --- Submit -------------------------------------------------------------------

/**
 * Check-in outcome:
 *  - `ok`            — the server returned a per-child result array (AC-1..AC-5).
 *                      Individual children may still be blocked; the caller reads
 *                      `response.results` and renders each outcome.
 *  - `no_open_visit` — the mother has no `open` visit (409, EDGE-3); no custody
 *                      row was created — the UI shows "open a visit first".
 *  - `error`         — an FE-only transport fault. A 401/403 never reaches here —
 *                      authzFetch redirects (and throws AuthzRedirect) before this
 *                      resolves, so a denial is never painted.
 */
export type CheckinOutcome =
  | { status: "ok"; response: CheckinResponse }
  | { status: "no_open_visit" }
  | { status: "error" };

/** Narrow an unknown body to a CheckinResponse (a `results` array is the marker). */
function parseCheckinResponse(body: unknown): CheckinResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as { visitId?: unknown; results?: unknown };
  if (typeof b.visitId === "string" && Array.isArray(b.results)) {
    return body as CheckinResponse;
  }
  return null;
}

export async function submitCheckin(
  childIds: string[],
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CheckinOutcome> {
  try {
    const res = await authzFetch(
      `${deps.apiBase}/v1/childcare/checkin`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        // §3 — ONLY childIds; mother_id / visit_id / nanuna_id are server-resolved.
        body: JSON.stringify({ childIds }),
      },
      deps.authz,
    );

    if (res.status === 409) {
      const b = (await safeJson(res)) as { status?: unknown } | null;
      if (b && b.status === "no_open_visit") return { status: "no_open_visit" };
      return { status: "error" };
    }

    if (!res.ok) return { status: "error" };

    const response = parseCheckinResponse(await safeJson(res));
    return response ? { status: "ok", response } : { status: "error" };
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
