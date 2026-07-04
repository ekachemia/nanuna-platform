/**
 * FE binding for mother self-service booking (us_book_appointment) against the
 * MERGED backend scheduling surface:
 *   POST /v1/scheduling/bookings                 -> Booking (201) | 409 slot_unavailable | 422
 *   GET  /v1/scheduling/bookings                 -> { bookings: Booking[] } (own only, AC-6)
 *   GET  /v1/scheduling/services?status=active    -> { services: Service[] }  (mother-readable, PR #70)
 *   GET  /v1/scheduling/providers?status=active   -> { providers: Provider[] } (mother-readable, PR #70)
 *   GET  /v1/scheduling/rooms?status=active       -> { rooms: Room[] }        (mother-readable, PR #70)
 *
 * mother_id is NEVER in the request — it is session-derived server-side (§3, AC-6);
 * the create DTO carries only serviceId/providerId/roomId/startAt/endAt. The §M+3.1
 * no-double-book race is decided in the DB (two EXCLUDE constraints, D-2); the loser
 * gets a 409 { code:'slot_unavailable' } which this module maps to a recoverable
 * outcome (AC-2 / EDGE-1). Horizon/lead (≤30d, ≥1h, D-1/AC-4) and end_at>start_at
 * (EDGE-3) are validated client-side for a fast feedback loop; the server re-validates
 * against its own now() (never the client clock) as the authority.
 *
 * All reads/writes route through authzFetch so a mother's 401/403 redirects and no
 * data is painted on a denial (the backend RolesGuard + RLS are the real enforcement).
 *
 * MONEY (§M+1): a booking has NO money field — the fee/charge is billing's (OOS-3).
 * The service's VAT-inclusive price (tetri) lives on public.services; we reuse the
 * services lib's tetri→GEL display seam (formatGel) for the review/browse price line.
 *
 * Pure, dependency-light helpers so the contract mapping + window validation are
 * unit-testable without a browser (vitest env is node). UI lives in the /app/book +
 * /app/bookings route components, which drive these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import { listServices, type Service } from "./services";
import { listProviders, listRooms, type Provider, type Room } from "./resources";

export { apiBase, type IdentityClientDeps };
export { formatGel } from "./services";
export type { Service, Provider, Room };

type Deps = IdentityClientDeps & { authz: AuthzFetchDeps };

// --- Booking horizon (D-1, AC-4): min 1h lead, max 30 days ahead --------------
// Mirrors booking.dto.ts MIN_LEAD_MS / MAX_HORIZON_MS verbatim.
export const MIN_LEAD_MS = 60 * 60 * 1000; // 1 hour
export const MAX_HORIZON_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// --- Contract types (mirror booking.dto.ts verbatim) -------------------------

export type BookingType = "appointment" | "walk_in";
export type BookingStatus = "booked" | "in_progress" | "done" | "cancelled" | "no_show";

/** §M+3.1 conflict attribution on a 409 slot_unavailable (best-effort; recovery is identical). */
export type BookingConflictOn = "provider" | "room" | "unknown";

/** Canonical booking read model (201 on create; each item in the own-list read). */
export interface Booking {
  id: string;
  motherId: string; // session-derived (AC-6)
  serviceId: string;
  providerId: string;
  roomId: string;
  visitId: string | null; // null until arrival (§6)
  type: BookingType; // 'appointment' here
  startAt: string;
  endAt: string;
  status: BookingStatus; // 'booked' on create
  cancellationFeeGel: number | null; // null here (set by us_cancel_reschedule)
  createdAt: string;
  updatedAt: string;
}

/** POST body — mother_id is NEVER sent (§3, AC-6). */
export interface CreateBookingPayload {
  serviceId: string;
  providerId: string;
  roomId: string;
  startAt: string; // ISO8601 (with timezone / Z)
  endAt: string;
}

// --- Reads for the booking form (mother-readable ACTIVE set, PR #70) ----------

export type ListActiveServicesOutcome =
  | { status: "ok"; services: Service[] }
  | { status: "error" };

/** The service-browse source (AC-1 first step). Active only — the server forces it. */
export async function listActiveServices(deps: Deps): Promise<ListActiveServicesOutcome> {
  const out = await listServices({ status: "active" }, deps);
  return out.status === "ok" ? { status: "ok", services: out.services } : { status: "error" };
}

export type ListActiveProvidersOutcome =
  | { status: "ok"; providers: Provider[] }
  | { status: "error" };

/** The provider picker source (slot picker). Active only (EDGE-2). */
export async function listActiveProviders(deps: Deps): Promise<ListActiveProvidersOutcome> {
  const out = await listProviders({ status: "active" }, deps);
  return out.status === "ok" ? { status: "ok", providers: out.providers } : { status: "error" };
}

export type ListActiveRoomsOutcome = { status: "ok"; rooms: Room[] } | { status: "error" };

/** The room picker source (slot picker). Active only (EDGE-2). */
export async function listActiveRooms(deps: Deps): Promise<ListActiveRoomsOutcome> {
  const out = await listRooms({ status: "active" }, deps);
  return out.status === "ok" ? { status: "ok", rooms: out.rooms } : { status: "error" };
}

// --- Window validation (client-side fast feedback; server is authority) -------

/** i18n error keys for the booking window (EDGE-3, AC-4/D-1). */
export type BookingWindowError =
  | "book.window.error.durationInvalid" // EDGE-3: end_at <= start_at
  | "book.window.error.leadTooSoon" // AC-4: start_at < now()+1h
  | "book.window.error.horizonTooFar"; // AC-4: start_at > now()+30d

/**
 * Validate a chosen window against the horizon/lead rule (D-1, AC-4) and
 * end_at>start_at (EDGE-3), evaluated against a supplied `now` (injected so it is
 * deterministic in tests; the component passes Date.now()). Returns null when the
 * window is submittable. The SERVER re-validates against its own now() — this is a
 * fast client guard only, never the authority (clock-skew is the server's concern).
 */
export function validateBookingWindow(
  input: { startAt: string; endAt: string },
  now: number = Date.now(),
): BookingWindowError | null {
  const start = new Date(input.startAt).getTime();
  const end = new Date(input.endAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "book.window.error.durationInvalid";
  // EDGE-3 — zero / negative duration.
  if (!(end > start)) return "book.window.error.durationInvalid";
  const lead = start - now;
  if (lead < MIN_LEAD_MS) return "book.window.error.leadTooSoon"; // AC-4
  if (lead > MAX_HORIZON_MS) return "book.window.error.horizonTooFar"; // AC-4
  return null;
}

/**
 * Compute end_at from a start time + a chosen duration in minutes (AC-3 / §5). The
 * catalog default_duration_min only SEEDS the duration control; whatever the mother
 * picks here is what ends up on the wire. Returns an ISO string. A non-positive
 * duration yields end == start, which validateBookingWindow then rejects (EDGE-3).
 */
export function buildEndAt(startAt: string, durationMin: number): string {
  const start = new Date(startAt).getTime();
  const minutes = Number.isFinite(durationMin) ? Math.trunc(durationMin) : 0;
  return new Date(start + Math.max(0, minutes) * 60 * 1000).toISOString();
}

// --- Create (the golden race, AC-1 / AC-2 / EDGE-1) --------------------------

/**
 * Create outcome.
 *  - `booked` (AC-1): the new booking → the Booking-confirmed screen.
 *  - `slot_unavailable` (AC-2 / EDGE-1 / §M+3.1): the 409 race loser → the
 *    recoverable Slot-unavailable notice; NO row was created. `conflictOn` is
 *    best-effort attribution (RISK-2); the recovery is the same either way.
 *  - `out_of_horizon` (AC-4): the 422 horizon/lead reject (e.g. time elapsed
 *    during the flow) → route back to the Slot picker.
 *  - `inactive_resource` (EDGE-2): the 422 for a deactivated service/provider/room
 *    referenced via a stale form → route back to the Slot picker.
 *  - `invalid_window` (EDGE-3): the 422 end<=start backstop.
 *  - `error`: an FE-only transport fault (retry).
 * A 401/403 never reaches here — authzFetch redirects (throws AuthzRedirect) first.
 */
export type CreateBookingOutcome =
  | { status: "booked"; booking: Booking }
  | { status: "slot_unavailable"; conflictOn: BookingConflictOn }
  | { status: "out_of_horizon" }
  | { status: "inactive_resource" }
  | { status: "invalid_window" }
  | { status: "error" };

export async function submitCreateBooking(
  payload: CreateBookingPayload,
  deps: Deps,
): Promise<CreateBookingOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/bookings`,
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

  // 422 — horizon/lead (AC-4), inactive resource (EDGE-2), or end<=start (EDGE-3).
  if (res.status === 422) {
    const kind = await read422Status(res);
    if (kind === "out_of_horizon") return { status: "out_of_horizon" };
    if (kind === "inactive_resource") return { status: "inactive_resource" };
    if (kind === "invalid_window") return { status: "invalid_window" };
    return { status: "error" };
  }

  if (!res.ok) return { status: "error" };

  try {
    const booking = (await res.json()) as Booking;
    if (booking && typeof booking.id === "string") return { status: "booked", booking };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Best-effort read of the 409 conflictOn attribution (RISK-2). Defaults to unknown. */
async function readConflictOn(res: Response): Promise<BookingConflictOn> {
  try {
    const body = (await res.json()) as { conflictOn?: unknown };
    if (body.conflictOn === "provider" || body.conflictOn === "room") return body.conflictOn;
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** Read the 422 discriminant (server `status` field) so the UI can route (AC-4/EDGE-2/EDGE-3). */
async function read422Status(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { status?: unknown };
    return typeof body.status === "string" ? body.status : null;
  } catch {
    return null;
  }
}

// --- Own-bookings read (AC-6) ------------------------------------------------

export type ListOwnBookingsOutcome =
  | { status: "ok"; bookings: Booking[] }
  | { status: "error" };

/** AC-6 — the mother's OWN bookings only; the server scopes by session (RLS). */
export async function listOwnBookings(deps: Deps): Promise<ListOwnBookingsOutcome> {
  const res = await authzFetch(`${deps.apiBase}/v1/scheduling/bookings`, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { bookings?: unknown };
    if (Array.isArray(body.bookings))
      return { status: "ok", bookings: body.bookings as Booking[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
