import { describe, expect, it, vi } from "vitest";
import {
  FREE_CANCEL_CUTOFF_MS,
  formatFee,
  isFreeCancellation,
  submitCancelBooking,
  submitMarkNoShow,
  submitRescheduleBooking,
  submitReverseNoShow,
  type Booking,
  type ReschedulePayload,
} from "../../lib/scheduling/booking-lifecycle";

/**
 * FE binding to the MERGED backend BOOKINGS lifecycle surface (us_cancel_reschedule).
 * Fetch is injected so the contract mapping + the 24h free/fee outcome preview + the fee
 * ₾ display are testable without a network/browser (vitest env is node). Role-gated calls
 * route through authzFetch; a no-op redirect is passed since 2xx/404/409/422 never redirect
 * (the 403→/403 path is covered by e2e against a real 403 body).
 *
 * mother_id is NEVER sent (§3, AC-6); the booking id is the path param. The §M+3.1 reschedule
 * race loser 409 maps to a recoverable slot_unavailable with the original UNCHANGED (EDGE-1).
 * The 24h boundary (D-1, EDGE-2) is evaluated against an injected now() so it is deterministic.
 */

const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/app/bookings/b1" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const BOOKING_ID = "b1";
const NOW = Date.parse("2026-07-02T10:00:00.000Z");

const RESCHEDULED: Booking = {
  id: BOOKING_ID,
  motherId: "11111111-1111-1111-1111-111111111111",
  serviceId: "22222222-2222-2222-2222-222222222222",
  providerId: "33333333-3333-3333-3333-333333333333",
  roomId: "44444444-4444-4444-4444-444444444444",
  visitId: null,
  type: "appointment",
  startAt: "2026-07-10T12:00:00.000Z",
  endAt: "2026-07-10T13:00:00.000Z",
  status: "booked",
  cancellationFeeGel: null,
  createdAt: "2026-07-02T09:00:00.000Z",
  updatedAt: "2026-07-02T09:30:00.000Z",
};

const RESCHEDULE_PAYLOAD: ReschedulePayload = {
  startAt: "2026-07-10T12:00:00.000Z",
  endAt: "2026-07-10T13:00:00.000Z",
};

// --- isFreeCancellation (AC-1 free / AC-2 fee, EDGE-2 boundary) ---------------

describe("isFreeCancellation (D-1 24h rule — inclusive at exactly 24h, EDGE-2)", () => {
  it("ac1_more_than_24h_out_is_free", () => {
    const start = new Date(NOW + FREE_CANCEL_CUTOFF_MS + 60 * 1000).toISOString(); // 24h+1m
    expect(isFreeCancellation(start, NOW)).toBe(true);
  });

  it("edge2_exactly_24h_out_is_free_inclusive", () => {
    const start = new Date(NOW + FREE_CANCEL_CUTOFF_MS).toISOString(); // exactly 24h
    expect(isFreeCancellation(start, NOW)).toBe(true);
  });

  it("edge2_23h59m_out_incurs_the_fee", () => {
    const start = new Date(NOW + FREE_CANCEL_CUTOFF_MS - 60 * 1000).toISOString(); // 23h59m
    expect(isFreeCancellation(start, NOW)).toBe(false);
  });

  it("ac2_well_within_24h_incurs_the_fee", () => {
    const start = new Date(NOW + 60 * 60 * 1000).toISOString(); // 1h out
    expect(isFreeCancellation(start, NOW)).toBe(false);
  });

  it("a non-finite start defaults to the fee-bearing framing", () => {
    expect(isFreeCancellation("not-a-date", NOW)).toBe(false);
  });
});

// --- formatFee (D-2 fee ₾ display from tetri) --------------------------------

describe("formatFee (D-2 — tetri→₾ display of the recorded fee)", () => {
  it("formats a recorded fee in tetri to ₾", () => {
    // service ₾60 (6000 tetri) → 50% fee 3000 tetri → ₾30.00 (charter example).
    expect(formatFee(3000)).toBe("₾30.00");
  });

  it("formats the rounded-half fee (4999 tetri service → 2500)", () => {
    expect(formatFee(2500)).toBe("₾25.00");
  });

  it("returns null when there is no fee (free cancel — AC-1)", () => {
    expect(formatFee(null)).toBeNull();
    expect(formatFee(undefined)).toBeNull();
  });
});

// --- submitCancelBooking (AC-1, AC-2, EDGE-3, EDGE-4, AC-6 no motherId) -------

describe("submitCancelBooking", () => {
  it("ac1_free_cancel_maps_200_cancelled_null_fee_and_never_sends_motherId", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ status: "cancelled", feeApplied: false, cancellationFeeGel: null }, 200),
    );
    const out = await submitCancelBooking(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "cancelled", feeApplied: false, cancellationFeeGel: null });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings/b1/cancel`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // AC-6 — no body; ownership is session-derived server-side.
    expect(init.body).toBeUndefined();
  });

  it("ac2_late_cancel_maps_200_cancelled_with_fee", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ status: "cancelled", feeApplied: true, cancellationFeeGel: 3000 }, 200),
    );
    const out = await submitCancelBooking(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "cancelled", feeApplied: true, cancellationFeeGel: 3000 });
  });

  it("edge3_already_cancelled_is_a_benign_no_op_not_an_error", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(
        { status: "already_cancelled", feeApplied: false, cancellationFeeGel: null },
        200,
      ),
    );
    const out = await submitCancelBooking(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({
      status: "already_cancelled",
      feeApplied: false,
      cancellationFeeGel: null,
    });
  });

  it("edge4_maps_422_invalid_state_for_in_progress_or_done", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_state" }, 422));
    const out = await submitCancelBooking(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid_state");
  });

  it("maps a 404 (foreign/absent booking) to not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "not_found" }, 404));
    const out = await submitCancelBooking(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("not_found");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitCancelBooking(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- submitRescheduleBooking (AC-4, AC-5, EDGE-1, EDGE-4, AC-6) ---------------

describe("submitRescheduleBooking", () => {
  it("ac4_maps_200_to_rescheduled_and_never_sends_motherId", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(RESCHEDULED, 200));
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "rescheduled", booking: RESCHEDULED });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings/b1`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("PATCH");
    const sent = JSON.parse(init.body as string);
    expect(sent).toEqual(RESCHEDULE_PAYLOAD);
    expect(sent).not.toHaveProperty("motherId");
  });

  it("ac4_forwards_optional_provider_and_room_change", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(RESCHEDULED, 200));
    const payload: ReschedulePayload = {
      ...RESCHEDULE_PAYLOAD,
      providerId: "p2",
      roomId: "r2",
    };
    await submitRescheduleBooking(BOOKING_ID, payload, { apiBase: API, fetch, authz: authz(fetch) });
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent.providerId).toBe("p2");
    expect(sent.roomId).toBe("r2");
  });

  it("edge1_maps_409_slot_unavailable_original_unchanged_with_conflictOn", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ code: "slot_unavailable", conflictOn: "provider" }, 409),
    );
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "provider" });
  });

  it("edge1_room_conflict_attribution", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ code: "slot_unavailable", conflictOn: "room" }, 409),
    );
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "room" });
  });

  it("edge1_unknown_conflict_attribution_defaults_gracefully", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ code: "slot_unavailable" }, 409));
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "unknown" });
  });

  it("ac5_maps_422_out_of_horizon", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "out_of_horizon" }, 422));
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("out_of_horizon");
  });

  it("maps_422_invalid_window (end<=start backstop)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_window" }, 422));
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("invalid_window");
  });

  it("edge4_maps_422_invalid_state_for_non_booked", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_state" }, 422));
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("invalid_state");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitRescheduleBooking(BOOKING_ID, RESCHEDULE_PAYLOAD, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("error");
  });
});

// --- submitMarkNoShow (AC-3 — operator-only) ---------------------------------

describe("submitMarkNoShow (AC-3)", () => {
  it("ac3_maps_200_no_show_with_fee", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ status: "no_show", cancellationFeeGel: 3000 }, 200),
    );
    const out = await submitMarkNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "no_show", cancellationFeeGel: 3000 });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings/b1/no-show`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });

  it("maps_422_not_passed (start not yet passed)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "not_passed" }, 422));
    const out = await submitMarkNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("not_passed");
  });

  it("maps_422_invalid_state (not booked)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_state" }, 422));
    const out = await submitMarkNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid_state");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitMarkNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- submitReverseNoShow (EDGE-5 — operator-only) ----------------------------

describe("submitReverseNoShow (EDGE-5)", () => {
  it("edge5_maps_200_booked_fee_cleared", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ status: "booked", cancellationFeeGel: null }, 200),
    );
    const out = await submitReverseNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "booked", cancellationFeeGel: null });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings/b1/reverse-no-show`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });

  it("maps_422_invalid_state (not a no_show booking)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_state" }, 422));
    const out = await submitReverseNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid_state");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitReverseNoShow(BOOKING_ID, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});
