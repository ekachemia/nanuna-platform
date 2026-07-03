/**
 * FE binding for CLOSE + desk MARK-PAID (us_close_visit) against the MERGED backend
 * billing surface (services/api/.../billing/close-visit.controller.ts +
 * dto/close-visit.dto.ts):
 *
 *   POST /v1/billing/visits/:id/close      — finalize the tab (open → closed).
 *        Operator-only (reception_admin/admin).
 *        -> 200 CloseVisitResponse { visit, totalGel, closed }   (AC-1; closed:true real, false no-op)
 *        -> 409 { error:'children_in_care', children:[…] }       (AC-3 §10 safety gate)
 *        -> 403 { status:'forbidden' }                           (AC-5 non-operator — authzFetch → /403)
 *
 *   POST /v1/billing/visits/:id/mark-paid  — record desk payment (closed → settled).
 *        Mother for HER OWN visit OR reception_admin/admin for any visit (D-6).
 *        -> 200 MarkVisitPaidResponse { visit, totalGel, settled }  (AC-2; settled:true real, false no-op)
 *        -> 409 { error:'visit_not_closed', currentStatus:'open' }  (EDGE-7 cannot settle an open visit)
 *        -> 403 { status:'forbidden' }                             (mother on another mother's visit — authzFetch → /403)
 *
 * Idempotency (AC-5, EDGE-5/6): a re-close on a non-open visit returns closed:false, and a
 * re-mark on a settled visit returns settled:false — both no-ops, never an error. The FE surfaces
 * the current (already settled/closed) state, not a failure.
 *
 * The §10 SAFETY GATE is server-authoritative: close returns 409 children_in_care with the NAMED
 * children still in care; the FE renders the blocker naming them (AC-3) — there is no "close anyway"
 * (D-2/UX-D2). The visit stays open; no total, no event, no audit.
 *
 * Money (§M+1): totalGel on the wire is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive. The
 * tetri→GEL display seam is reused from ./visits (the single read-side money seam) so no component
 * formats money by hand.
 *
 * Operator/mother writes route through authzFetch, so a 401/403 is redirected (session-expiry →
 * /login, forbidden → /403) and NO visit data is ever painted — the backend RolesGuard + ownership
 * re-check + RLS are the authoritative enforcement (tech.md threat model); this is the UI gate.
 *
 * Pure, dependency-light helpers so the contract mapping + money conversion are unit-testable
 * without a browser (vitest env is node). UI lives in the /console/visits/:id and /app/tab route
 * components, which drive these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import { formatGel, tetriToGel, type VisitDto } from "./visits";

export { apiBase, formatGel, tetriToGel, type IdentityClientDeps, type VisitDto };

// --- Contract types (mirror dto/close-visit.dto.ts verbatim) -----------------

/** A child still in care, named in the §10 safety-gate rejection (AC-3). */
export interface ChildInCare {
  childId: string;
  name: string;
  nanunaId: string | null;
}

// --- Close (open → closed) — operator-only -----------------------------------

/**
 * Close outcome — distinct statuses so the tab surfaces the right screen:
 *  - `closed`          (AC-1) — the visit is now closed; `closed` flags a real close (true)
 *                        vs an idempotent no-op on an already non-open visit (false, AC-5/EDGE-5).
 *  - `children_in_care`(AC-3) — the §10 safety gate blocked the close; `children` names those still
 *                        in care so the blocker can list them. The visit stays open.
 *  - `error`           — an FE-only transport fault. A 401/403 never reaches here — authzFetch
 *                        redirects before this resolves (AC-5).
 */
export type CloseVisitOutcome =
  | { status: "closed"; visit: VisitDto; totalGel: number; closed: boolean }
  | { status: "children_in_care"; children: ChildInCare[] }
  | { status: "error" };

export async function closeVisit(
  input: { visitId: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CloseVisitOutcome> {
  const url = `${deps.apiBase}/v1/billing/visits/${encodeURIComponent(input.visitId)}/close`;
  const res = await authzFetch(url, { method: "POST" }, deps.authz);

  if (res.status === 409) {
    // The only 409 on close is the §10 safety gate (children_in_care) — name them (AC-3).
    const body = await safeJson<{ error?: string; children?: ChildInCare[] }>(res);
    if (body?.error === "children_in_care") {
      return { status: "children_in_care", children: Array.isArray(body.children) ? body.children : [] };
    }
    return { status: "error" };
  }
  if (!res.ok) return { status: "error" };

  const body = await safeJson<{ visit?: VisitDto; totalGel?: number; closed?: boolean }>(res);
  if (body?.visit && typeof body.visit.id === "string") {
    return {
      status: "closed",
      visit: body.visit,
      totalGel: typeof body.totalGel === "number" ? body.totalGel : body.visit.totalGel,
      closed: Boolean(body.closed),
    };
  }
  return { status: "error" };
}

// --- Mark-paid (closed → settled) — mother-own OR operator --------------------

/**
 * Mark-paid outcome:
 *  - `settled`          (AC-2) — the visit is now settled; `settled` flags a real settle (true) vs an
 *                        idempotent no-op on an already-settled visit (false, AC-5/EDGE-6).
 *  - `visit_not_closed` (EDGE-7) — mark-paid was attempted on a still-open visit; cannot settle an
 *                        unclosed visit. Close it first.
 *  - `error`            — an FE-only transport fault. A 401/403 never reaches here — authzFetch
 *                        redirects before this resolves (a mother on another mother's visit → /403).
 */
export type MarkPaidOutcome =
  | { status: "settled"; visit: VisitDto; totalGel: number; settled: boolean }
  | { status: "visit_not_closed" }
  | { status: "error" };

export async function markVisitPaid(
  input: { visitId: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<MarkPaidOutcome> {
  const url = `${deps.apiBase}/v1/billing/visits/${encodeURIComponent(input.visitId)}/mark-paid`;
  const res = await authzFetch(url, { method: "POST" }, deps.authz);

  if (res.status === 409) {
    // The only 409 on mark-paid is a settle-before-close attempt (EDGE-7).
    const body = await safeJson<{ error?: string }>(res);
    if (body?.error === "visit_not_closed") return { status: "visit_not_closed" };
    return { status: "error" };
  }
  if (!res.ok) return { status: "error" };

  const body = await safeJson<{ visit?: VisitDto; totalGel?: number; settled?: boolean }>(res);
  if (body?.visit && typeof body.visit.id === "string") {
    return {
      status: "settled",
      visit: body.visit,
      totalGel: typeof body.totalGel === "number" ? body.totalGel : body.visit.totalGel,
      settled: Boolean(body.settled),
    };
  }
  return { status: "error" };
}

/** Parse a JSON body without throwing on an empty/non-JSON response. */
async function safeJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
