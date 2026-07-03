/**
 * FE binding for the caregiver dashboard (us_nanuna_dashboard) against the MERGED
 * backend childcare dashboard surface
 * (services/api/src/modules/childcare/dashboard.controller.ts + dto/dashboard.dto.ts):
 *
 *   GET  /v1/childcare/dashboard                        -> { children: DashboardChild[] }  (AC-1/EDGE-1/EDGE-4)
 *   GET  /v1/childcare/dashboard/child/:childId         -> ChildCareCard | 403 (EDGE-3 IDOR / EDGE-2)
 *   GET  /v1/childcare/dashboard/child/:childId/activity -> { entries: ActivityEntry[] }   (AC-4 recent feed)
 *   POST /v1/childcare/activity  { childId, note }      -> ActivityEntry (201) | 400 | 403  (AC-4)
 *
 * Every route is nanuna-only (RolesGuard @Roles('nanuna')). The defining property is
 * STRICT assignment scoping (§3/§7, AC-1/AC-3): the caregiver id is ALWAYS the
 * session id (auth.uid()) server-side, NEVER a param — the FE never sends a
 * nanuna_id. The :childId path is only a FILTER within her already-scoped in_care
 * set; a guessed/non-assigned/released id yields 403 with NO data (IDOR-proof,
 * EDGE-3 / EDGE-2). So all reads/writes here route through authzFetch: on 401/403
 * it redirects (to /login or /403) and throws AuthzRedirect BEFORE any sensitive
 * child health data (§4) can be painted — the backend RolesGuard + RLS remain the
 * authoritative enforcement, this is the FE defense-in-depth gate.
 *
 * No route here reads or exposes any billing/visit/money data (AC-5) — there is no
 * such field on any of these shapes and no such endpoint bound.
 *
 * Pure, dependency-light helpers so the contract mapping + note validation are
 * unit-testable without a browser (vitest env is node). UI lives in the /caregiver
 * route components, which drive these.
 */

import { AuthzRedirect, authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror dto/dashboard.dto.ts verbatim) -------------------

/** One dashboard row: her assigned in_care child + glanceable safety badges (§4). */
export interface DashboardChild {
  childId: string;
  custodyId: string;
  name: string;
  ageYears: number;
  photoUrl: string | null; // sensitive (§4)
  inCareSince: string; // check_in_at ISO
  safetyFlags: { hasAllergies: boolean; hasMedical: boolean; hasSpecialNeeds: boolean };
}
export interface DashboardResponse {
  children: DashboardChild[]; // [] ⇒ empty state (EDGE-1)
}

/** The care card — sensitive child health data (§4, AC-2), only for a held child. */
export interface ChildCareCard {
  childId: string;
  name: string;
  ageYears: number;
  photoUrl: string | null;
  allergies: string | null; // sensitive
  medicalNotes: string | null; // sensitive
  specialNeeds: string | null;
  preferences: string | null;
  inCareSince: string;
}

/** One logged care note (AC-4). */
export interface ActivityEntry {
  id: string;
  childId: string;
  nanunaId: string;
  note: string;
  createdAt: string; // ISO
}
export interface ActivityListResponse {
  entries: ActivityEntry[];
}

// --- Client note validation (empty/blank note cannot be submitted, AC-4) -----

/** i18n key for the note error. `null` ⇒ ok to submit. */
export type ActivityNoteError = "caregiver.activity.error.empty";

/**
 * Guard the note before any request. The backend Zod contract
 * (`note: z.string().trim().min(1)`) is authoritative; matching it here avoids a
 * needless 400 and keeps the Save button honest. A blank/whitespace-only note is
 * rejected (no empty entries, ux DL-4). Returns null when the note has content.
 */
export function validateNote(note: string): ActivityNoteError | null {
  return note.trim().length === 0 ? "caregiver.activity.error.empty" : null;
}

// --- Dashboard list (AC-1 / EDGE-1 / EDGE-4) ---------------------------------

/**
 * Dashboard outcome. `ok` carries her currently-assigned in_care children (may be
 * `[]` ⇒ empty state, EDGE-1); `error` is an FE-only transport fault. A 401/403
 * never reaches here — authzFetch redirects (and throws AuthzRedirect) before this
 * resolves, so another caregiver's data is never painted (AC-3).
 */
export type DashboardOutcome =
  | { status: "ok"; children: DashboardChild[] }
  | { status: "error" };

export async function loadDashboard(
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<DashboardOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/childcare/dashboard`,
    { method: "GET" },
    deps.authz,
  );
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { children?: unknown };
    if (Array.isArray(body.children)) {
      return { status: "ok", children: body.children as DashboardChild[] };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Child care card (AC-2 / AC-3 / EDGE-2 / EDGE-3) -------------------------

/**
 * Care-card outcome. `ok` carries the sensitive care card for a HELD in_care child
 * (AC-2); `forbidden` is a 403 — she is not currently assigned that child (a
 * guessed/direct id, EDGE-3 IDOR, or a child released mid-session, EDGE-2) and NO
 * data is returned; `error` is a transport fault. The 403 body is uniform and
 * resource-neutral (never names the child), so the UI shows a calm "no longer in
 * your care" notice without disclosing whether the id exists.
 *
 * Note: unlike a page-level authzFetch redirect, a 403 here is handled INLINE (not
 * a redirect to /403) so a child released while she has the card open surfaces the
 * neutral "no longer in your care" message on the care screen and returns her to
 * the dashboard, per ux EDGE-2 — rather than bouncing to the shared Forbidden page.
 * To keep that inline handling, this reads the status BEFORE authz redirect logic
 * would fire: we call the raw injected fetch for the 403-as-data case and only fall
 * back to authzFetch's redirect for a 401 (session expiry).
 */
export type CareCardOutcome =
  | { status: "ok"; card: ChildCareCard }
  | { status: "forbidden" }
  | { status: "error" };

export async function loadCareCard(
  childId: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CareCardOutcome> {
  const doFetch = deps.authz.fetch;
  let res: Response;
  try {
    res = await doFetch(
      `${deps.apiBase}/v1/childcare/dashboard/child/${encodeURIComponent(childId)}`,
      { method: "GET" },
    );
  } catch {
    return { status: "error" };
  }

  // Session expiry is a global concern → let authzFetch's redirect fire (login).
  if (res.status === 401) {
    const target = authzTarget(deps.authz);
    deps.authz.redirect(target);
    throw new AuthzRedirect("session_expired", target);
  }

  // 403 is handled INLINE as "not (or no longer) her child" — no data, calm notice,
  // never a redirect to /403 (ux EDGE-2/EDGE-3). No child data crosses the wire on a
  // 403, so nothing sensitive can be painted.
  if (res.status === 403) return { status: "forbidden" };

  if (!res.ok) return { status: "error" };
  try {
    const card = (await res.json()) as ChildCareCard;
    if (card && typeof card.childId === "string") return { status: "ok", card };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Build the login target for a session-expiry from the care card (return-to preserved). */
function authzTarget(authz: AuthzFetchDeps): string {
  // Mirror authzFetch's own target resolution for a session-expired status.
  // buildExpiredLoginUrl lives behind authzRedirectTarget; re-import here would be
  // circular-ish, so we compute the simplest safe target: /login preserving path.
  const path = authz.currentPath ?? null;
  const base = "/login?expired=1";
  return path ? `${base}&returnTo=${encodeURIComponent(path)}` : base;
}

// --- Recent activity feed (AC-4) ---------------------------------------------

/**
 * Activity-feed outcome. `ok` carries her recent entries for the child (may be
 * `[]` ⇒ "no activity yet"); `error` is a transport fault. Scoped server-side to
 * her current in_care assignment; a 401/403 redirects via authzFetch before this
 * resolves.
 */
export type ActivityFeedOutcome =
  | { status: "ok"; entries: ActivityEntry[] }
  | { status: "error" };

export async function loadActivityFeed(
  childId: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ActivityFeedOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/childcare/dashboard/child/${encodeURIComponent(childId)}/activity`,
    { method: "GET" },
    deps.authz,
  );
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { entries?: unknown };
    if (Array.isArray(body.entries)) {
      return { status: "ok", entries: body.entries as ActivityEntry[] };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Log a care activity (AC-4) ----------------------------------------------

/**
 * Log-activity outcome. `created` carries the new entry (AC-4); `forbidden` is a
 * 403 — the child is not (or no longer) her in_care child, so the save is refused
 * with no row written (EDGE-2 released-before-save, EDGE-3); `invalid` is a 400
 * (empty/blank note reached the server despite the client guard); `error` is a
 * transport fault. A 401 (session expiry) redirects via authzFetch and never
 * resolves to a status here.
 */
export type LogActivityOutcome =
  | { status: "created"; entry: ActivityEntry }
  | { status: "forbidden" }
  | { status: "invalid" }
  | { status: "error" };

export async function submitLogActivity(
  childId: string,
  note: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<LogActivityOutcome> {
  const doFetch = deps.authz.fetch;
  let res: Response;
  try {
    res = await doFetch(`${deps.apiBase}/v1/childcare/activity`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // §3 — ONLY childId + note travel; the author (nanuna_id) is server-resolved
      // from the session, NEVER sent by the FE.
      body: JSON.stringify({ childId, note }),
    });
  } catch {
    return { status: "error" };
  }

  if (res.status === 401) {
    const target = authzTarget(deps.authz);
    deps.authz.redirect(target);
    throw new AuthzRedirect("session_expired", target);
  }

  // 403 handled inline (released-before-save / not her child) — no row, calm notice.
  if (res.status === 403) return { status: "forbidden" };

  if (res.status === 201) {
    try {
      const entry = (await res.json()) as ActivityEntry;
      if (entry && typeof entry.id === "string") return { status: "created", entry };
      return { status: "error" };
    } catch {
      return { status: "error" };
    }
  }

  if (res.status === 400) return { status: "invalid" };

  return { status: "error" };
}
