import { describe, expect, it, vi } from "vitest";
import {
  listProviders,
  listRooms,
  submitCreateProvider,
  submitCreateRoom,
  submitDeactivateProvider,
  submitDeactivateRoom,
  submitReactivateProvider,
  submitReactivateRoom,
  submitUpdateProvider,
  submitUpdateRoom,
  toProviderPayload,
  toRoomPayload,
  validateProviderForm,
  validateRoomForm,
  type Provider,
  type ProviderFormValues,
  type Room,
  type RoomFormValues,
} from "../../lib/scheduling/resources";

/**
 * FE binding to the MERGED backend scheduling resource endpoints (us_providers_rooms):
 *   /v1/scheduling/providers  and  /v1/scheduling/rooms  (both reception_admin/admin).
 * Fetch is injected so the contract mapping + form validation are testable without a
 * network/browser. The role-gated calls route through authzFetch (deps.authz); a no-op
 * redirect is passed since 2xx responses never redirect — the 403→/403 path is covered
 * by the e2e tests against a real 403 body.
 *
 * Providers carry a name + category (shared service_category enum, D-2); rooms carry a
 * name only (AC-2). DELETE soft-deactivates (D-1). Duplicate display names are allowed
 * (EDGE-3). Blank names (EDGE-4) and invalid categories (EDGE-2) are rejected.
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/catalog/resources" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const PROVIDER: Provider = {
  id: "p1",
  name: "Nino",
  category: "hair",
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};

const ROOM: Room = {
  id: "r1",
  name: "Studio A",
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};

const VALID_PROVIDER_FORM: ProviderFormValues = { name: "Nino", category: "hair" };
const VALID_ROOM_FORM: RoomFormValues = { name: "Studio A" };

// --- Provider form validation ------------------------------------------------

describe("validateProviderForm", () => {
  it("ac1_accepts_a_fully_valid_provider", () => {
    expect(validateProviderForm(VALID_PROVIDER_FORM)).toEqual({});
  });

  it("edge4_requires_a_non_empty_name", () => {
    expect(validateProviderForm({ ...VALID_PROVIDER_FORM, name: "   " }).name).toBe(
      "resources.form.error.nameRequired",
    );
  });

  it("edge2_requires_a_category_from_the_enum", () => {
    expect(validateProviderForm({ ...VALID_PROVIDER_FORM, category: "" }).category).toBe(
      "resources.form.error.categoryRequired",
    );
    expect(
      validateProviderForm({ ...VALID_PROVIDER_FORM, category: "massage" as never }).category,
    ).toBe("resources.form.error.categoryRequired");
  });

  it("edge3_duplicate_display_name_is_allowed_no_uniqueness_error", () => {
    // Two providers with the same name both validate — id-distinct, no collision.
    expect(validateProviderForm({ name: "Nino", category: "nail" })).toEqual({});
  });
});

describe("toProviderPayload", () => {
  it("ac1_trims_the_name_and_keeps_category", () => {
    expect(toProviderPayload({ name: "  Nino  ", category: "hair" })).toEqual({
      name: "Nino",
      category: "hair",
    });
  });
});

// --- Room form validation ----------------------------------------------------

describe("validateRoomForm", () => {
  it("ac2_accepts_a_valid_room", () => {
    expect(validateRoomForm(VALID_ROOM_FORM)).toEqual({});
  });

  it("edge4_requires_a_non_empty_name", () => {
    expect(validateRoomForm({ name: "   " }).name).toBe("resources.form.error.roomNameRequired");
  });

  it("edge3_duplicate_room_name_is_allowed", () => {
    expect(validateRoomForm({ name: "Studio A" })).toEqual({});
  });
});

describe("toRoomPayload", () => {
  it("ac2_trims_the_name", () => {
    expect(toRoomPayload({ name: "  Studio A  " })).toEqual({ name: "Studio A" });
  });
});

// --- Providers list ----------------------------------------------------------

describe("listProviders", () => {
  it("returns providers and forwards the status filter (AC-4/AC-5 list semantics)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ providers: [PROVIDER] }));
    const out = await listProviders(
      { status: "inactive" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "ok", providers: [PROVIDER] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/providers?status=inactive`);
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listProviders(
      { status: "active" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });
});

// --- Rooms list --------------------------------------------------------------

describe("listRooms", () => {
  it("returns rooms and forwards the status filter", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ rooms: [ROOM] }));
    const out = await listRooms({ status: "all" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", rooms: [ROOM] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/rooms?status=all`);
  });
});

// --- Create provider ---------------------------------------------------------

describe("submitCreateProvider", () => {
  it("ac1_posts_name_and_category_and_maps_created", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(PROVIDER, 201));
    const out = await submitCreateProvider(toProviderPayload(VALID_PROVIDER_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "created", provider: PROVIDER });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/providers`);
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toEqual({ name: "Nino", category: "hair" });
  });

  it("edge2_maps_a_400_to_validation_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "bad" }, 400));
    const out = await submitCreateProvider(toProviderPayload(VALID_PROVIDER_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("validation_error");
  });
});

// --- Create room -------------------------------------------------------------

describe("submitCreateRoom", () => {
  it("ac2_posts_name_only_and_maps_created", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(ROOM, 201));
    const out = await submitCreateRoom(toRoomPayload(VALID_ROOM_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "created", room: ROOM });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/rooms`);
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toEqual({ name: "Studio A" }); // no category (AC-2)
  });
});

// --- Edit --------------------------------------------------------------------

describe("submitUpdateProvider", () => {
  it("ac3_patches_and_maps_updated", async () => {
    const updated = { ...PROVIDER, name: "Nino B" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(updated));
    const out = await submitUpdateProvider(
      { id: "p1", payload: { name: "Nino B", category: "hair" } },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "updated", provider: updated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/providers/p1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
  });

  it("maps a 404 to not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    const out = await submitUpdateProvider(
      { id: "ghost", payload: { name: "X", category: "hair" } },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("not_found");
  });
});

describe("submitUpdateRoom", () => {
  it("ac3_patches_room_name_and_maps_updated", async () => {
    const updated = { ...ROOM, name: "Studio B" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(updated));
    const out = await submitUpdateRoom(
      { id: "r1", payload: { name: "Studio B" } },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "updated", room: updated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/rooms/r1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
  });
});

// --- Deactivate / Reactivate -------------------------------------------------

describe("submitDeactivateProvider", () => {
  it("ac4_deletes_soft_and_maps_ok_with_inactive_provider", async () => {
    const deactivated = { ...PROVIDER, active: false };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(deactivated));
    const out = await submitDeactivateProvider(
      { id: "p1" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "ok", provider: deactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/providers/p1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("DELETE");
  });
});

describe("submitReactivateProvider", () => {
  it("ac6_posts_activate_and_maps_ok_with_active_provider", async () => {
    const reactivated = { ...PROVIDER, active: true };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(reactivated));
    const out = await submitReactivateProvider(
      { id: "p1" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "ok", provider: reactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/providers/p1/activate`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });
});

describe("submitDeactivateRoom", () => {
  it("ac4_deletes_soft_and_maps_ok_with_inactive_room", async () => {
    const deactivated = { ...ROOM, active: false };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(deactivated));
    const out = await submitDeactivateRoom({ id: "r1" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", room: deactivated });
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("DELETE");
  });
});

describe("submitReactivateRoom", () => {
  it("ac6_posts_activate_and_maps_ok_with_active_room", async () => {
    const reactivated = { ...ROOM, active: true };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(reactivated));
    const out = await submitReactivateRoom(
      { id: "r1" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "ok", room: reactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/rooms/r1/activate`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });
});
