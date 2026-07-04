/**
 * FE binding for the RECEPTION-created walk-in (us_walk_in_booking) against the
 * MERGED backend scheduling surface (services/api/.../walk-in.controller.ts +
 * dto/walk-in.dto.ts, PR #75):
 *
 *   POST /v1/scheduling/bookings/walk-in   (reception_admin / admin, RolesGuard)
 *     body: { motherId, serviceId, providerId, roomId, startAt?, endAt }
 *       -> 201 Booking (type='walk_in', status='in_progress', visit_id=null)   (AC-1/D-1)
 *       -> 409 { code:'slot_unavailable', conflictOn:'provider'|'room'|... }    (AC-2/EDGE-1/§M+3.1)
 *       -> 422 { status:'invalid_window' }                                      (EDGE-3 end<=start)
 *       -> 422 { status:'inactive_resource' }                                   (EDGE-3 deactivated)
 *       -> 422 { status:'invalid_mother' }                                      (D-3 non-mother id)
 *
 * The active-set reads for the pickers reuse the SAME operator-readable endpoints as the
 * catalog/booking form (GET /v1/scheduling/{services,providers,rooms}?status=active) via
 * the sibling bookings lib — re-exported here so callers have a single import site.
 *
 * Two structural differences from mother self-service booking (us_book_appointment):
 *   1. mother_id IS a body field here: reception books FOR a chosen mother (D-3). It is
 *      still server-validated (role='mother') and never trusted raw — the FE only shape-
 *      guards the id before submit; the backend is the authority.
 *   2. NO 1h-lead / 30-day-horizon (D-2, AC-4): a walk-in starts now by definition. The
 *      client window guard checks ONLY end_at > start_at (EDGE-3); there is deliberately
 *      no lead/horizon validation. `startAt` may be omitted (server anchors it to now()).
 *
 * MONEY (§M+1): a booking carries NO money field — the fee/charge is billing's (OOS-4).
 * Childcare is never gated (AC-5): there is no child field anywhere in this contract.
 *
 * All reads/writes route through authzFetch so a non-operator (403) is redirected to /403
 * and no data is ever painted (the backend RolesGuard + RLS are the real enforcement).
 * Pure, dependency-light + fetch-injected so the mapping + validation are unit-testable
 * without a browser (vitest env is node). UI lives in the /console/bookings/new route.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import {
  listActiveProviders,
  listActiveRooms,
  listActiveServices,
  type Booking,
  type BookingStatus,
  type BookingType,
  type Provider,
  type Room,
  type Service,
} from "./bookings";

export { apiBase, type IdentityClientDeps };
export { formatGel } from "./services";
export { listActiveProviders, listActiveRooms, listActiveServices };
export type {
  Booking,
  BookingStatus,
  BookingType,
  Provider,
  Room,
  Service,
};
export type {
  ListActiveProvidersOutcome,
  ListActiveRoomsOutcome,
  ListActiveServicesOutcome,
} from "./bookings";

type Deps = IdentityClientDeps & { authz: AuthzFetchDeps };

// --- POST body (mirrors CreateWalkInRequest in walk-in.dto.ts verbatim) -------

/**
 * The walk-in create payload. Unlike the mother self-service create, `motherId` IS
 * sent (reception books for a chosen mother, D-3) — the server validates it is a
 * role='mother' user. `startAt` is optional (server defaults to now(), D-2/AC-4).
 */
export interface CreateWalkInPayload {
  motherId: string;
  serviceId: string;
  providerId: string;
  roomId: string;
  startAt?: string; // ISO8601; omit to let the server anchor to now() (D-2/AC-4)
  endAt: string;
}

// --- Mother-id shape guard (client fast-feedback; server is authority) --------

/** UUID shape guard; the backend `z.string().uuid()` + role check remain authoritative. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** i18n key for the mother-select field error. `null` ⇒ ok to submit. */
export type WalkInMotherError =
  | "walkin.mother.error.required"
  | "walkin.mother.error.invalid"
  | null;

/** Validate the operator-entered mother id before submit (client guard; D-3). */
export function validateWalkInMotherId(raw: string): WalkInMotherError {
  const v = raw.trim();
  if (v.length === 0) return "walkin.mother.error.required";
  if (!UUID_RE.test(v)) return "walkin.mother.error.invalid";
  return null;
}

// --- Window: end_at > start_at ONLY — NO lead/horizon (D-2/AC-4) --------------

/** i18n key for the walk-in window error. `null` ⇒ ok to submit. */
export type WalkInWindowError = "walkin.window.error.durationInvalid" | null;

/**
 * Validate the walk-in window. A walk-in starts NOW by definition, so — unlike the
 * appointment flow — there is NO 1h-lead and NO 30-day-horizon check (D-2, AC-4).
 * The ONLY constraint is end_at > start_at (EDGE-3). `startAt` defaults to `now` so a
 * caller may pass only a duration-derived endAt against the current clock.
 */
export function validateWalkInWindow(
  input: { startAt?: string; endAt: string },
  now: number = Date.now(),
): WalkInWindowError {
  const start = input.startAt ? new Date(input.startAt).getTime() : now;
  const end = new Date(input.endAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end))
    return "walkin.window.error.durationInvalid";
  if (!(end > start)) return "walkin.window.error.durationInvalid"; // EDGE-3
  return null;
}

/**
 * Compute end_at from a start time + a chosen duration in minutes (AC-3 / §5). The
 * catalog default_duration_min only SEEDS the duration control; whatever the operator
 * picks is what ends up on the wire. Returns an ISO string. A non-positive duration
 * yields end == start, which validateWalkInWindow then rejects (EDGE-3).
 */
export function buildEndAt(startAtMs: number, durationMin: number): string {
  const minutes = Number.isFinite(durationMin) ? Math.trunc(durationMin) : 0;
  return new Date(startAtMs + Math.max(0, minutes) * 60 * 1000).toISOString();
}

// --- Create (the golden race, AC-1 / AC-2 / EDGE-1) --------------------------

/**
 * Create outcome:
 *  - `created` (AC-1/D-1): the new walk-in (type='walk_in', status='in_progress') →
 *    the Walk-in confirmed screen.
 *  - `slot_unavailable` (AC-2 / EDGE-1 / §M+3.1): the 409 race loser → the recoverable
 *    Resource-busy notice; NO row was created. `conflictOn` is best-effort attribution.
 *  - `inactive_resource` (EDGE-3): a deactivated service/provider/room via a stale form.
 *  - `invalid_window` (EDGE-3): the 422 end<=start backstop.
 *  - `invalid_mother` (D-3): the id is not a role='mother' user.
 *  - `error`: an FE-only transport fault (retry).
 * A 401/403 never reaches here — authzFetch redirects (throws AuthzRedirect) first.
 */
export type CreateWalkInOutcome =
  | { status: "created"; booking: Booking }
  | { status: "slot_unavailable"; conflictOn: "provider" | "room" | "unknown" }
  | { status: "inactive_resource" }
  | { status: "invalid_window" }
  | { status: "invalid_mother" }
  | { status: "error" };

export async function submitCreateWalkIn(
  payload: CreateWalkInPayload,
  deps: Deps,
): Promise<CreateWalkInOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/bookings/walk-in`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    deps.authz,
  );

  // 409 — the §M+3.1 race loser (AC-2 / EDGE-1). No row was created.
  if (res.status === 409) {
    const conflictOn = await readConflictOn(res);
    return { status: "slot_unavailable", conflictOn };
  }

  // 422 — inactive resource (EDGE-3), end<=start (EDGE-3), or non-mother id (D-3).
  if (res.status === 422) {
    const kind = await read422Status(res);
    if (kind === "inactive_resource") return { status: "inactive_resource" };
    if (kind === "invalid_window") return { status: "invalid_window" };
    if (kind === "invalid_mother") return { status: "invalid_mother" };
    return { status: "error" };
  }

  if (!res.ok) return { status: "error" };

  try {
    const booking = (await res.json()) as Booking;
    if (booking && typeof booking.id === "string") return { status: "created", booking };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Best-effort read of the 409 conflictOn attribution. Defaults to unknown. */
async function readConflictOn(res: Response): Promise<"provider" | "room" | "unknown"> {
  try {
    const body = (await res.json()) as { conflictOn?: unknown };
    if (body.conflictOn === "provider" || body.conflictOn === "room") return body.conflictOn;
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** Read the 422 discriminant (server `status` field) so the UI can route. */
async function read422Status(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { status?: unknown };
    return typeof body.status === "string" ? body.status : null;
  } catch {
    return null;
  }
}
