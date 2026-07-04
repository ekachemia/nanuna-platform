/**
 * FE binding for the BOOKINGS lifecycle exits + reschedule (us_cancel_reschedule)
 * against the MERGED backend scheduling surface
 * (services/api/.../booking-lifecycle.controller.ts + dto/booking-lifecycle.dto.ts):
 *
 *   POST  /v1/scheduling/bookings/:id/cancel          (mother-owner or reception_admin)
 *     -> 200 CancelBookingResponse { status:'cancelled'|'already_cancelled', feeApplied, cancellationFeeGel }
 *     -> 422 { status:'invalid_state' }   (EDGE-4 — in_progress/done not cancellable here)
 *   PATCH /v1/scheduling/bookings/:id                 (reschedule; mother-owner or reception_admin)
 *     -> 200 Booking (still 'booked', new window)
 *     -> 409 { code:'slot_unavailable', conflictOn }  (§M+3.1 — original UNCHANGED, EDGE-1)
 *     -> 422 { status:'out_of_horizon' | 'invalid_window' | 'invalid_state' }  (AC-5 / EDGE-4)
 *   POST  /v1/scheduling/bookings/:id/no-show         (reception_admin/admin only, AC-3)
 *     -> 200 { status:'no_show', cancellationFeeGel }
 *     -> 422 { status:'invalid_state' | 'not_passed' }
 *   POST  /v1/scheduling/bookings/:id/reverse-no-show (reception_admin/admin only, EDGE-5)
 *     -> 200 { status:'booked', cancellationFeeGel:null }
 *     -> 422 { status:'invalid_state' }
 *
 * mother_id is NEVER in a request — ownership is session-derived server-side (§3, AC-6);
 * the booking id is the path param. A mother may act only on her own booking; the backend
 * RLS + owner re-check are the authoritative enforcement (a foreign booking is a 404, never
 * a leak). All calls route through authzFetch so a 401/403 redirects and no booking data is
 * painted on a denial.
 *
 * MONEY (§M+1, D-2): the late-cancel / no-show fee is COMPUTED by the backend as 50% of the
 * booked service price — `round(service.price_gel * 0.5)` in integer tetri, GEL. This module
 * reads it off the response (never computes the amount) and reuses the tetri→₾ display seam
 * (formatGel). The 24h free/fee OUTCOME is previewed client-side against server-authoritative
 * behaviour (isFreeCancellation) for the confirm-dialog copy — the server re-evaluates against
 * its own now() as the authority (never the client clock, D-1). No money moves here (OOS-1/OOS-2).
 *
 * Pure, dependency-light helpers so the contract mapping + fee/outcome preview are unit-testable
 * without a browser (vitest env is node). UI lives in the /app/bookings/:id detail component,
 * which drives these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import { formatGel } from "./services";
import { type Booking, type BookingConflictOn } from "./bookings";

export { apiBase, type IdentityClientDeps, formatGel };
export type { Booking };

type Deps = IdentityClientDeps & { authz: AuthzFetchDeps };

// --- The 24h free-cancellation cutoff (D-1) — mirrors booking-lifecycle.dto.ts -------
/** Free cancellation iff `(start_at - now()) >= 24h` (inclusive at exactly 24h — D-1, EDGE-2). */
export const FREE_CANCEL_CUTOFF_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Preview whether a cancellation is FREE (no fee) for a given booking start, evaluated against
 * a supplied `now` (injected so the boundary is deterministic in tests; the component passes
 * Date.now()). This is the copy driver for the Cancel confirmation (AC-1 free vs AC-2 fee).
 * The SERVER re-evaluates against its own now() as the authority (D-1) — this is a preview only.
 */
export function isFreeCancellation(startAtIso: string, now: number = Date.now()): boolean {
  const start = new Date(startAtIso).getTime();
  if (!Number.isFinite(start)) return false; // a bad start defaults to the fee-bearing framing
  return start - now >= FREE_CANCEL_CUTOFF_MS;
}

/**
 * A ₾ display of the recorded cancellation fee, or null when there is no fee. `cancellationFeeGel`
 * is integer tetri off the backend response (D-2); this reuses the single tetri→₾ display seam.
 */
export function formatFee(cancellationFeeGel: number | null | undefined): string | null {
  return cancellationFeeGel == null ? null : formatGel(cancellationFeeGel);
}

// --- Cancel (AC-1 / AC-2 / EDGE-2 / EDGE-3 / EDGE-4) ---------------------------------

/** Cancel result mapped from the backend CancelBookingResponse (200) + failure modes. */
export type CancelOutcome =
  | {
      status: "cancelled" | "already_cancelled";
      feeApplied: boolean;
      cancellationFeeGel: number | null;
    }
  | { status: "invalid_state" } // EDGE-4 — in_progress/done (422)
  | { status: "not_found" } // foreign/absent booking (404)
  | { status: "error" }; // transport fault

export async function submitCancelBooking(
  bookingId: string,
  deps: Deps,
): Promise<CancelOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/bookings/${encodeURIComponent(bookingId)}/cancel`,
    { method: "POST" },
    deps.authz,
  );

  if (res.status === 404) return { status: "not_found" };
  if (res.status === 422) return { status: "invalid_state" }; // EDGE-4
  if (!res.ok) return { status: "error" };

  try {
    const body = (await res.json()) as {
      status?: unknown;
      feeApplied?: unknown;
      cancellationFeeGel?: unknown;
    };
    // EDGE-3 idempotent: 'already_cancelled' is a benign no-op, surfaced (not an error).
    if (body.status === "cancelled" || body.status === "already_cancelled") {
      return {
        status: body.status,
        feeApplied: body.feeApplied === true,
        cancellationFeeGel:
          typeof body.cancellationFeeGel === "number" ? body.cancellationFeeGel : null,
      };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Reschedule (AC-4 / AC-5 / EDGE-1 / EDGE-4) --------------------------------------

/** Reschedule body — mother_id is NEVER sent (§3, AC-6). Optional resource change (AC-4). */
export interface ReschedulePayload {
  startAt: string; // ISO8601
  endAt: string;
  providerId?: string; // optional (AC-4)
  roomId?: string;
}

/**
 * Reschedule outcome.
 *  - `rescheduled` (AC-4): the updated booking (still 'booked', new window).
 *  - `slot_unavailable` (EDGE-1 / §M+3.1): the 409 race loser — the ORIGINAL booking is
 *    UNCHANGED (no half-moved state); recover by picking another slot. `conflictOn` is
 *    best-effort attribution; the recovery is identical either way.
 *  - `out_of_horizon` (AC-5): the 422 horizon/lead reject (<1h or >30d).
 *  - `invalid_window`: the 422 end<=start backstop.
 *  - `invalid_state` (EDGE-4): the booking is not 'booked' (in_progress/done/cancelled).
 *  - `not_found`: a foreign/absent booking (404).
 *  - `error`: a transport fault.
 * A 401/403 never reaches here — authzFetch redirects first.
 */
export type RescheduleOutcome =
  | { status: "rescheduled"; booking: Booking }
  | { status: "slot_unavailable"; conflictOn: BookingConflictOn }
  | { status: "out_of_horizon" }
  | { status: "invalid_window" }
  | { status: "invalid_state" }
  | { status: "not_found" }
  | { status: "error" };

export async function submitRescheduleBooking(
  bookingId: string,
  payload: ReschedulePayload,
  deps: Deps,
): Promise<RescheduleOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/bookings/${encodeURIComponent(bookingId)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    deps.authz,
  );

  // 409 — the §M+3.1 race loser (EDGE-1). The original booking is unchanged.
  if (res.status === 409) {
    return { status: "slot_unavailable", conflictOn: await readConflictOn(res) };
  }

  // 422 — horizon/lead (AC-5), end<=start, or wrong state (EDGE-4).
  if (res.status === 422) {
    const kind = await readStatusField(res);
    if (kind === "out_of_horizon") return { status: "out_of_horizon" };
    if (kind === "invalid_window") return { status: "invalid_window" };
    if (kind === "invalid_state") return { status: "invalid_state" };
    return { status: "error" };
  }

  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) return { status: "error" };

  try {
    const booking = (await res.json()) as Booking;
    if (booking && typeof booking.id === "string") return { status: "rescheduled", booking };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- No-show (AC-3) — operator-only --------------------------------------------------

/** No-show outcome mapped from NoShowResponse (200) + failure modes. */
export type NoShowOutcome =
  | { status: "no_show"; cancellationFeeGel: number | null }
  | { status: "invalid_state" } // not 'booked' (422)
  | { status: "not_passed" } // start_at not yet passed (422)
  | { status: "not_found" }
  | { status: "error" };

export async function submitMarkNoShow(
  bookingId: string,
  deps: Deps,
): Promise<NoShowOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/bookings/${encodeURIComponent(bookingId)}/no-show`,
    { method: "POST" },
    deps.authz,
  );

  if (res.status === 404) return { status: "not_found" };
  if (res.status === 422) {
    const kind = await readStatusField(res);
    if (kind === "not_passed") return { status: "not_passed" };
    return { status: "invalid_state" };
  }
  if (!res.ok) return { status: "error" };

  try {
    const body = (await res.json()) as { status?: unknown; cancellationFeeGel?: unknown };
    if (body.status === "no_show") {
      return {
        status: "no_show",
        cancellationFeeGel:
          typeof body.cancellationFeeGel === "number" ? body.cancellationFeeGel : null,
      };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Reverse no-show (EDGE-5) — operator-only ---------------------------------------

/** Reverse-no-show outcome mapped from ReverseNoShowResponse (200) + failure modes. */
export type ReverseNoShowOutcome =
  | { status: "booked"; cancellationFeeGel: null }
  | { status: "invalid_state" } // not 'no_show' (422)
  | { status: "not_found" }
  | { status: "error" };

export async function submitReverseNoShow(
  bookingId: string,
  deps: Deps,
): Promise<ReverseNoShowOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/bookings/${encodeURIComponent(bookingId)}/reverse-no-show`,
    { method: "POST" },
    deps.authz,
  );

  if (res.status === 404) return { status: "not_found" };
  if (res.status === 422) return { status: "invalid_state" };
  if (!res.ok) return { status: "error" };

  try {
    const body = (await res.json()) as { status?: unknown };
    if (body.status === "booked") return { status: "booked", cancellationFeeGel: null };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- shared response readers --------------------------------------------------------

/** Best-effort read of the 409 conflictOn attribution. Defaults to 'unknown'. */
async function readConflictOn(res: Response): Promise<BookingConflictOn> {
  try {
    const body = (await res.json()) as { conflictOn?: unknown };
    if (body.conflictOn === "provider" || body.conflictOn === "room") return body.conflictOn;
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** Read the discriminant `status` field off a 422 body so the UI can route. */
async function readStatusField(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { status?: unknown };
    return typeof body.status === "string" ? body.status : null;
  } catch {
    return null;
  }
}
