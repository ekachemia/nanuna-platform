import { describe, expect, it, vi } from "vitest";
import {
  buildEndAt,
  listActiveProviders,
  listActiveRooms,
  listActiveServices,
  submitCreateWalkIn,
  validateWalkInMotherId,
  validateWalkInWindow,
  type Booking,
  type CreateWalkInPayload,
} from "../../lib/scheduling/walk-in";

/**
 * FE binding to the MERGED backend reception WALK-IN surface (us_walk_in_booking, PR #75).
 * Fetch is injected so the contract mapping + validation are testable without a network/
 * browser (vitest env is node). Role-gated calls route through authzFetch; a no-op redirect
 * is passed since 2xx/409/422 never redirect (the 403→/403 path is covered by e2e).
 *
 * Unlike mother self-service booking, mother_id IS sent (reception books FOR the mother, D-3)
 * — but the server validates role='mother'. There is deliberately NO 1h-lead / 30-day-horizon
 * (D-2, AC-4): the window guard checks ONLY end_at > start_at (EDGE-3). The §M+3.1 race loser
 * 409 maps to a recoverable slot_unavailable (AC-2 / EDGE-1).
 */

const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/bookings/new" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";
const NOW = Date.parse("2026-07-02T10:00:00.000Z");

const PAYLOAD: CreateWalkInPayload = {
  motherId: MOTHER_ID,
  serviceId: "22222222-2222-2222-2222-222222222222",
  providerId: "33333333-3333-3333-3333-333333333333",
  roomId: "44444444-4444-4444-4444-444444444444",
  startAt: "2026-07-02T10:00:00.000Z",
  endAt: "2026-07-02T10:45:00.000Z",
};

const WALK_IN: Booking = {
  id: "w1",
  motherId: MOTHER_ID,
  serviceId: PAYLOAD.serviceId,
  providerId: PAYLOAD.providerId,
  roomId: PAYLOAD.roomId,
  visitId: null, // §6 — binds at arrival (OOS-3)
  type: "walk_in",
  startAt: PAYLOAD.startAt!,
  endAt: PAYLOAD.endAt,
  status: "in_progress", // D-1 — born in_progress
  cancellationFeeGel: null,
  createdAt: "2026-07-02T10:00:00.000Z",
  updatedAt: "2026-07-02T10:00:00.000Z",
};

// --- validateWalkInMotherId (D-3 client shape guard) -------------------------

describe("validateWalkInMotherId (D-3 — client shape guard)", () => {
  it("rejects an empty id", () => {
    expect(validateWalkInMotherId("")).toBe("walkin.mother.error.required");
    expect(validateWalkInMotherId("   ")).toBe("walkin.mother.error.required");
  });

  it("rejects a non-uuid id", () => {
    expect(validateWalkInMotherId("not-a-uuid")).toBe("walkin.mother.error.invalid");
  });

  it("accepts a valid uuid", () => {
    expect(validateWalkInMotherId(MOTHER_ID)).toBeNull();
    expect(validateWalkInMotherId(`  ${MOTHER_ID}  `)).toBeNull();
  });
});

// --- buildEndAt (AC-3 variable duration) -------------------------------------

describe("buildEndAt (AC-3 — variable duration set at creation)", () => {
  it("ac3_endAt_reflects_chosen_duration_not_catalog_default", () => {
    // Catalog hint might be 45; the operator chose 90 — end reflects 90.
    const start = Date.parse("2026-07-02T12:00:00.000Z");
    expect(buildEndAt(start, 90)).toBe("2026-07-02T13:30:00.000Z");
  });

  it("ac3_different_duration_yields_different_window", () => {
    const start = Date.parse("2026-07-02T12:00:00.000Z");
    expect(buildEndAt(start, 30)).toBe("2026-07-02T12:30:00.000Z");
    expect(buildEndAt(start, 60)).toBe("2026-07-02T13:00:00.000Z");
  });

  it("edge3_zero_duration_yields_end_equal_start", () => {
    const start = Date.parse("2026-07-02T12:00:00.000Z");
    expect(buildEndAt(start, 0)).toBe("2026-07-02T12:00:00.000Z");
  });
});

// --- validateWalkInWindow (AC-4 NO horizon/lead; EDGE-3 end>start) -----------

describe("validateWalkInWindow (AC-4 — no lead/horizon; EDGE-3 end>start)", () => {
  it("ac4_a_start_of_now_is_accepted_no_lead_applies", () => {
    // A walk-in starts NOW — a sub-1h lead that the appointment flow rejects is fine here.
    const startAt = new Date(NOW).toISOString();
    const endAt = new Date(NOW + 45 * 60 * 1000).toISOString();
    expect(validateWalkInWindow({ startAt, endAt }, NOW)).toBeNull();
  });

  it("ac4_omitted_startAt_defaults_to_now_and_is_accepted", () => {
    const endAt = new Date(NOW + 30 * 60 * 1000).toISOString();
    expect(validateWalkInWindow({ endAt }, NOW)).toBeNull();
  });

  it("ac4_a_far_future_start_is_accepted_no_horizon_applies", () => {
    // 60 days out — the appointment 30-day horizon does NOT apply to a walk-in.
    const startAt = new Date(NOW + 60 * 24 * 60 * 60 * 1000).toISOString();
    const endAt = new Date(NOW + 60 * 24 * 60 * 60 * 1000 + 45 * 60 * 1000).toISOString();
    expect(validateWalkInWindow({ startAt, endAt }, NOW)).toBeNull();
  });

  it("edge3_rejects_end_equal_start", () => {
    const startAt = new Date(NOW).toISOString();
    expect(validateWalkInWindow({ startAt, endAt: startAt }, NOW)).toBe(
      "walkin.window.error.durationInvalid",
    );
  });

  it("edge3_rejects_end_before_start", () => {
    const startAt = new Date(NOW + 60 * 60 * 1000).toISOString();
    const endAt = new Date(NOW).toISOString();
    expect(validateWalkInWindow({ startAt, endAt }, NOW)).toBe(
      "walkin.window.error.durationInvalid",
    );
  });
});

// --- submitCreateWalkIn (AC-1, AC-2, EDGE-1, EDGE-3, D-3) --------------------

describe("submitCreateWalkIn", () => {
  it("ac1_maps_201_to_created_walk_in_and_sends_motherId", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(WALK_IN, 201));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "created", booking: WALK_IN });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/bookings/walk-in`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // D-3 — unlike self-service booking, motherId IS sent (reception books FOR the mother).
    const sent = JSON.parse(init.body as string);
    expect(sent).toEqual(PAYLOAD);
    expect(sent.motherId).toBe(MOTHER_ID);
    // D-1 — the created row is a walk_in that is already in_progress.
    if (out.status === "created") {
      expect(out.booking.type).toBe("walk_in");
      expect(out.booking.status).toBe("in_progress");
      expect(out.booking.visitId).toBeNull();
    }
  });

  it("ac2_maps_409_slot_unavailable_provider_conflict", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(
        { code: "slot_unavailable", conflictOn: "provider", message: "busy" },
        409,
      ),
    );
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "provider" });
  });

  it("ac2_maps_409_slot_unavailable_room_conflict", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ code: "slot_unavailable", conflictOn: "room" }, 409));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "room" });
  });

  it("ac2_unknown_conflict_attribution_defaults_gracefully", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ code: "slot_unavailable" }, 409));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "slot_unavailable", conflictOn: "unknown" });
  });

  it("edge3_maps_422_inactive_resource", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "inactive_resource" }, 422));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("inactive_resource");
  });

  it("edge3_maps_422_invalid_window", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_window" }, 422));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid_window");
  });

  it("d3_maps_422_invalid_mother", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_mother" }, 422));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid_mother");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitCreateWalkIn(PAYLOAD, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("omits startAt from the body when not provided (server anchors to now, D-2)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(WALK_IN, 201));
    const { startAt: _drop, ...noStart } = PAYLOAD;
    await submitCreateWalkIn(noStart, { apiBase: API, fetch, authz: authz(fetch) });
    const init = fetch.mock.calls[0]![1] as RequestInit;
    const sent = JSON.parse(init.body as string);
    expect(sent).not.toHaveProperty("startAt");
    expect(sent.endAt).toBe(PAYLOAD.endAt);
  });
});

// --- Active-set reads for the pickers (operator-readable) ---------------------

describe("active-set reads (walk-in picker source)", () => {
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
    const prov = { id: "p1", name: "Nino", category: "hair", active: true, createdAt: "x", updatedAt: "x" };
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
