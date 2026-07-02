import { describe, expect, it, vi } from "vitest";
import {
  buildEndAt,
  listActiveProviders,
  listActiveRooms,
  listActiveServices,
  listOwnBookings,
  MAX_HORIZON_MS,
  MIN_LEAD_MS,
  submitCreateBooking,
  validateBookingWindow,
  type Booking,
  type CreateBookingPayload,
} from "../../lib/scheduling/bookings";

/**
 * FE binding to the MERGED backend scheduling BOOKINGS surface (us_book_appointment).
 * Fetch is injected so the contract mapping + window validation are testable without a
 * network/browser (vitest env is node). Role-gated calls route through authzFetch; a
 * no-op redirect is passed since 2xx/409/422 never redirect (the 403→/403 path is
 * covered by e2e against a real 403 body).
 *
 * mother_id is NEVER sent (§3, AC-6). The §M+3.1 race loser 409 maps to a recoverable
 * slot_unavailable (AC-2). Horizon/lead (D-1/AC-4) + end>start (EDGE-3) are validated
 * client-side against an injected now() so the boundaries are deterministic.
 */

const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/app/book" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";
const NOW = Date.parse("2026-07-02T10:00:00.000Z");

const PAYLOAD: CreateBookingPayload = {
  serviceId: "22222222-2222-2222-2222-222222222222",
  providerId: "33333333-3333-3333-3333-333333333333",
  roomId: "44444444-4444-4444-4444-444444444444",
  startAt: "2026-07-02T12:00:00.000Z",
  endAt: "2026-07-02T13:00:00.000Z",
};

const BOOKING: Booking = {
  id: "b1",
  motherId: MOTHER_ID,
  serviceId: PAYLOAD.serviceId,
  providerId: PAYLOAD.providerId,
  roomId: PAYLOAD.roomId,
  visitId: null, // §6
  type: "appointment",
  startAt: PAYLOAD.startAt,
  endAt: PAYLOAD.endAt,
  status: "booked",
  cancellationFeeGel: null,
  createdAt: "2026-07-02T09:00:00.000Z",
  updatedAt: "2026-07-02T09:00:00.000Z",
};

// --- buildEndAt (AC-3 variable duration) -------------------------------------

describe("buildEndAt (AC-3 — variable duration set at booking)", () => {
  it("ac3_endAt_reflects_chosen_duration_not_catalog_default", () => {
    // Catalog hint might be 45; the mother chose 90 — end reflects 90, not 45.
    expect(buildEndAt("2026-07-02T12:00:00.000Z", 90)).toBe("2026-07-02T13:30:00.000Z");
  });

  it("ac3_different_duration_yields_different_window", () => {
    expect(buildEndAt("2026-07-02T12:00:00.000Z", 30)).toBe("2026-07-02T12:30:00.000Z");
    expect(buildEndAt("2026-07-02T12:00:00.000Z", 60)).toBe("2026-07-02T13:00:00.000Z");
  });

  it("edge3_zero_duration_yields_end_equal_start", () => {
    expect(buildEndAt("2026-07-02T12:00:00.000Z", 0)).toBe("2026-07-02T12:00:00.000Z");
  });
});

// --- validateBookingWindow (AC-4 horizon/lead, EDGE-3) -----------------------

describe("validateBookingWindow (AC-4 / D-1 horizon+lead, EDGE-3)", () => {
  it("accepts a valid window (2h ahead, 60min)", () => {
    expect(
      validateBookingWindow(
        { startAt: "2026-07-02T12:00:00.000Z", endAt: "2026-07-02T13:00:00.000Z" },
        NOW,
      ),
    ).toBeNull();
  });

  it("edge3_rejects_end_equal_start", () => {
    expect(
      validateBookingWindow(
        { startAt: "2026-07-02T12:00:00.000Z", endAt: "2026-07-02T12:00:00.000Z" },
        NOW,
      ),
    ).toBe("book.window.error.durationInvalid");
  });

  it("edge3_rejects_end_before_start", () => {
    expect(
      validateBookingWindow(
        { startAt: "2026-07-02T13:00:00.000Z", endAt: "2026-07-02T12:00:00.000Z" },
        NOW,
      ),
    ).toBe("book.window.error.durationInvalid");
  });

  it("ac4_lead_boundary_exactly_1h_ahead_is_allowed", () => {
    const startAt = new Date(NOW + MIN_LEAD_MS).toISOString();
    const endAt = new Date(NOW + MIN_LEAD_MS + 30 * 60 * 1000).toISOString();
    expect(validateBookingWindow({ startAt, endAt }, NOW)).toBeNull();
  });

  it("ac4_lead_59m_ahead_is_rejected", () => {
    const startAt = new Date(NOW + MIN_LEAD_MS - 60 * 1000).toISOString();
    const endAt = new Date(NOW + MIN_LEAD_MS + 30 * 60 * 1000).toISOString();
    expect(validateBookingWindow({ startAt, endAt }, NOW)).toBe("book.window.error.leadTooSoon");
  });

  it("ac4_horizon_boundary_exactly_30d_ahead_is_allowed", () => {
    const startAt = new Date(NOW + MAX_HORIZON_MS).toISOString();
    const endAt = new Date(NOW + MAX_HORIZON_MS + 30 * 60 * 1000).toISOString();
    expect(validateBookingWindow({ startAt, endAt }, NOW)).toBeNull();
  });

  it("ac4_horizon_30d_plus_1m_is_rejected", () => {
    const startAt = new Date(NOW + MAX_HORIZON_MS + 60 * 1000).toISOString();
    const endAt = new Date(NOW + MAX_HORIZON_MS + 90 * 60 * 1000).toISOString();
    expect(validateBookingWindow({ startAt, endAt }, NOW)).toBe("book.window.error.horizonTooFar");
  });
});

// --- submitCreateBooking (AC-1, AC-2, EDGE-1, EDGE-2, EDGE-3, AC-6 no motherId) ---

describe("submitCreateBooking", () => {
  it("ac1_maps_201_to_booked_and_never_sends_motherId", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(BOOKING, 201));
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "booked", booking: BOOKING });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // AC-6 — mother_id is derived server-side; the body carries only the 5 fields.
    const sent = JSON.parse(init.body as string);
    expect(sent).toEqual(PAYLOAD);
    expect(sent).not.toHaveProperty("motherId");
  });

  it("ac2_maps_409_slot_unavailable_to_recoverable_outcome_with_conflictOn", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(
        { code: "slot_unavailable", conflictOn: "provider", message: "gone" },
        409,
      ),
    );
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "provider" });
  });

  it("ac2_room_conflict_attribution", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse({ code: "slot_unavailable", conflictOn: "room" }, 409),
    );
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "room" });
  });

  it("ac2_unknown_conflict_attribution_defaults_gracefully", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ code: "slot_unavailable" }, 409));
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "unknown" });
  });

  it("ac4_maps_422_out_of_horizon", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "out_of_horizon" }, 422));
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("out_of_horizon");
  });

  it("edge2_maps_422_inactive_resource", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "inactive_resource" }, 422));
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("inactive_resource");
  });

  it("edge3_maps_422_invalid_window", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_window" }, 422));
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid_window");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitCreateBooking(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- listOwnBookings (AC-6) --------------------------------------------------

describe("listOwnBookings (AC-6 — own scope)", () => {
  it("ac6_maps_200_to_own_bookings", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ bookings: [BOOKING] }, 200));
    const out = await listOwnBookings({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", bookings: [BOOKING] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("GET");
  });

  it("empty own-bookings maps to ok with []", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ bookings: [] }, 200));
    const out = await listOwnBookings({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", bookings: [] });
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listOwnBookings({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- Active-set reads for the form (mother-readable, PR #70) ------------------

describe("active-set reads (booking-form source, PR #70)", () => {
  it("listActiveServices requests status=active and maps ok", async () => {
    const svc = {
      id: "s1",
      name: "Haircut",
      category: "hair",
      defaultDurationMin: 45,
      priceGel: 5000,
      active: true,
      createdAt: "x",
      updatedAt: "x",
    };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ services: [svc] }, 200));
    const out = await listActiveServices({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", services: [svc] });
    expect(String(fetch.mock.calls[0]![0])).toContain("/v1/scheduling/services?status=active");
  });

  it("listActiveProviders requests status=active", async () => {
    const prov = {
      id: "p1",
      name: "Nino",
      category: "hair",
      active: true,
      createdAt: "x",
      updatedAt: "x",
    };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ providers: [prov] }, 200));
    const out = await listActiveProviders({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", providers: [prov] });
    expect(String(fetch.mock.calls[0]![0])).toContain("/v1/scheduling/providers?status=active");
  });

  it("listActiveRooms requests status=active", async () => {
    const room = { id: "r1", name: "Room A", active: true, createdAt: "x", updatedAt: "x" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ rooms: [room] }, 200));
    const out = await listActiveRooms({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", rooms: [room] });
    expect(String(fetch.mock.calls[0]![0])).toContain("/v1/scheduling/rooms?status=active");
  });

  it("a read fault maps to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    expect((await listActiveServices({ apiBase: API, fetch, authz: authz(fetch) })).status).toBe(
      "error",
    );
  });
});
