/**
 * FE binding for the VISIT spine (us_open_visit) against the MERGED backend billing
 * surface (services/api/.../billing.controller.ts + dto/visit.dto.ts):
 *
 *   POST /v1/billing/visits      { motherId }        (reception_admin/admin, RolesGuard)
 *                                  -> 201 OpenVisitResponse { visit, created:true }   (AC-1: new open)
 *                                  -> 200 OpenVisitResponse { visit, created:false }  (AC-2/AC-3: reuse)
 *                                  -> 404 { status:'unknown_mother' }                 (EDGE-3, AC-4)
 *                                  -> 403 { status:'forbidden' }                      (AC-4)
 *   GET  /v1/billing/visits/me   -> 200 VisitDto  | 404 (no open visit)               (mother, own tab)
 *
 * The open action is idempotent (D-3): the DB partial-unique index `visits_one_open_per_mother`
 * (§M+3.2) is the single-open authority, not app logic — so a re-open (or a raced double-click)
 * resolves to the SAME open visit with `created:false` and NO error. The FE never treats reuse as
 * a failure; it surfaces the neutral already-open notice (spec D-3 / ux UX-D2).
 *
 * Operator writes route through authzFetch, so a non-operator (403) is redirected to /403 and NO
 * visit data is ever painted — the backend RolesGuard + RLS are the authoritative enforcement
 * (tech.md threat model); this is the UI gate. The mother's own-tab read likewise routes through
 * authzFetch; her tenant scope is her session (RLS `mother_id = auth.uid()`), never a client id.
 *
 * MONEY (§M+1): `totalGel` on the wire is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive — 0 at
 * open (D-4). The tetri→GEL display conversion lives here (the single read-side seam) so no component
 * formats money by hand; ₾0.00 is the truthful state of a freshly opened tab (EDGE-4). No amount is
 * computed here — the total is finalized only at close (us_close_visit).
 *
 * Pure, dependency-light helpers so the contract mapping + money conversion are unit-testable
 * without a browser (vitest env is node). UI lives in the /console/today, /console/visits/:id and
 * /app/tab route components, which drive these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror dto/visit.dto.ts verbatim) -----------------------

/**
 * Visit lifecycle status (enum `visit_status`). The §10 lifecycle is
 * `open → closed → settled` (us_close_visit extends the merged VisitDto with
 * `closed`); `payment_pending` is reserved for Wave 2 (wallet auto-charge failed)
 * and is unused in MVP.
 */
export type VisitStatus = "open" | "closed" | "payment_pending" | "settled";

/** Canonical read model for a visit. `totalGel` is tetri (integer minor units). */
export interface VisitDto {
  id: string; // uuid
  motherId: string; // uuid → USERS(role=mother)
  status: VisitStatus;
  openedAt: string; // ISO timestamp
  openedBy: string; // uuid → operator USERS
  closedAt: string | null;
  closedBy: string | null;
  totalGel: number; // integer minor units (tetri); 0 at open (D-4), finalized at close
  // Settlement fields (us_close_visit); null until the closed → settled mark-paid.
  paymentMethod: "desk" | "wallet" | null;
  settledAt: string | null;
  settledBy: string | null;
}

/** POST /v1/billing/visits response — `created` distinguishes a genuine open (201) from reuse (200). */
export interface OpenVisitResponse {
  visit: VisitDto;
  created: boolean; // true = newly opened (audit + event fired); false = reused existing open visit
}

// --- Money: tetri -> GEL display seam (read-only; no amount computed here) ----

/** Convert whole tetri (backend) to a GEL number. 5000 → 50; 0 → 0. */
export function tetriToGel(tetri: number): number {
  return tetri / 100;
}

/**
 * Format tetri as a GEL display string with the ₾ symbol and 2 decimal places.
 * 0 → "₾0.00" (the empty-tab total at open, EDGE-4); 1250 → "₾12.50". Display-only.
 */
export function formatGel(tetri: number): string {
  return `₾${tetriToGel(tetri).toFixed(2)}`;
}

// --- Target-mother selection (Q-2: backend has no mother search; operator confirms an id) ---

/** UUID shape guard; the backend `z.string().uuid()` remains authoritative. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** i18n key for the mother-select field error. `null` ⇒ ok to open. */
export type MotherSelectError = "today.mother.error.required" | "today.mother.error.invalid" | null;

/** Validate the operator-entered mother id before opening a visit (AC-4 client guard). */
export function validateMotherId(raw: string): MotherSelectError {
  const v = raw.trim();
  if (v.length === 0) return "today.mother.error.required";
  if (!UUID_RE.test(v)) return "today.mother.error.invalid";
  return null;
}

// --- Open (or reuse) the mother's single open visit --------------------------

/**
 * Open outcome:
 *  - `opened`   (AC-1) — a NEW visit was created (201); land on its empty tab.
 *  - `reused`   (AC-2/AC-3/EDGE-1) — an open visit already existed (200); land on the SAME tab and
 *               show the neutral already-open notice. Idempotent no-op — never an error (D-3).
 *  - `unknown_mother` (EDGE-3/AC-4) — the id is not a registered mother (404); no visit created.
 *  - `error`    — an FE-only transport fault. A 401/403 never reaches here — authzFetch redirects
 *               (and throws AuthzRedirect) before this resolves, so a denial is never painted (AC-4).
 */
export type OpenVisitOutcome =
  | { status: "opened"; visit: VisitDto }
  | { status: "reused"; visit: VisitDto }
  | { status: "unknown_mother" }
  | { status: "error" };

export async function openVisit(
  input: { motherId: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<OpenVisitOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/billing/visits`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ motherId: input.motherId }),
    },
    deps.authz,
  );
  if (res.status === 404) return { status: "unknown_mother" };
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as Partial<OpenVisitResponse>;
    const visit = body.visit;
    if (visit && typeof visit.id === "string") {
      // 201 ⇒ created:true ⇒ opened; 200 ⇒ created:false ⇒ reused (D-3). The response `created`
      // flag is authoritative; the status code (201 vs 200) mirrors it.
      return body.created ? { status: "opened", visit } : { status: "reused", visit };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Mother reads her OWN open tab -------------------------------------------

/**
 * Own-tab outcome:
 *  - `open` — the mother has an open visit (200).
 *  - `none` — she has no open visit yet (404) — the friendly empty state, not an error.
 *  - `error` — an FE-only transport fault (authz denials are redirected upstream).
 */
export type OwnVisitOutcome =
  | { status: "open"; visit: VisitDto }
  | { status: "none" }
  | { status: "error" };

export async function getOwnVisit(
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<OwnVisitOutcome> {
  const res = await authzFetch(`${deps.apiBase}/v1/billing/visits/me`, { method: "GET" }, deps.authz);
  if (res.status === 404) return { status: "none" };
  if (!res.ok) return { status: "error" };
  try {
    const visit = (await res.json()) as Partial<VisitDto>;
    if (visit && typeof visit.id === "string") return { status: "open", visit: visit as VisitDto };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
