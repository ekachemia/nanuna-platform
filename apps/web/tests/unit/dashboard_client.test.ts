import { describe, expect, it, vi } from "vitest";
import { AuthzRedirect } from "../../lib/auth/authz-fetch";
import {
  loadActivityFeed,
  loadCareCard,
  loadDashboard,
  submitLogActivity,
  validateNote,
  type ActivityEntry,
  type ChildCareCard,
  type DashboardChild,
} from "../../lib/childcare/dashboard";

/**
 * FE binding to the MERGED backend caregiver-dashboard surface (us_nanuna_dashboard,
 * services/api/.../childcare/dashboard.controller.ts + dto/dashboard.dto.ts). All
 * routes are nanuna-only; the caregiver id is ALWAYS the session id server-side,
 * never a param (§3, AC-1/AC-3). Fetch is injected so the contract mapping + note
 * validation are testable without a network/browser (vitest env is node).
 *
 * The headline check is the IDOR gate (AC-3 / EDGE-3): a direct/guessed :childId she
 * is not assigned yields 403 with NO data. Sensitive child health data (§4) never
 * crosses on a denial. AC-5: no billing field exists on any bound shape.
 */

const API = "http://api.test";
const CHILD_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const CHILD_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const NANUNA = "cccccccc-cccc-cccc-cccc-cccccccccccc";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const authz = (fetch: typeof globalThis.fetch, redirect = vi.fn()) => ({
  fetch,
  redirect,
  currentPath: "/caregiver",
});

function dashChild(over: Partial<DashboardChild> = {}): DashboardChild {
  return {
    childId: CHILD_A,
    custodyId: "cust-1",
    name: "Nino",
    ageYears: 3,
    photoUrl: null,
    inCareSince: "2026-07-03T09:00:00Z",
    safetyFlags: { hasAllergies: true, hasMedical: false, hasSpecialNeeds: false },
    ...over,
  };
}

// --- validateNote (empty/blank cannot be submitted, AC-4) --------------------

describe("validateNote", () => {
  it("accepts a note with content", () => {
    expect(validateNote("fed and napped")).toBeNull();
    expect(validateNote("  ok  ")).toBeNull();
  });

  it("ac4_rejects_an_empty_or_blank_note (no request should follow)", () => {
    expect(validateNote("")).toBe("caregiver.activity.error.empty");
    expect(validateNote("   ")).toBe("caregiver.activity.error.empty");
    expect(validateNote("\t\n")).toBe("caregiver.activity.error.empty");
  });
});

// --- loadDashboard: AC-1 / EDGE-1 / EDGE-4 -----------------------------------

describe("loadDashboard", () => {
  it("ac1_lists_only_her_in_care_children_scoped_by_session", async () => {
    const children = [dashChild(), dashChild({ childId: CHILD_B, name: "Ana" })];
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ children }, 200));

    const out = await loadDashboard({ apiBase: API, fetch, authz: authz(fetch) });

    expect(out).toEqual({ status: "ok", children });
    // §3 — a plain scoped GET; the caregiver id is NEVER a query/body param.
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/childcare/dashboard`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(fetch.mock.calls[0]![0]).not.toContain("nanuna");
  });

  it("edge1_empty_list_maps_to_ok_with_empty_array (clean empty state, not an error)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ children: [] }, 200));
    const out = await loadDashboard({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", children: [] });
  });

  it("maps a transport fault (5xx) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await loadDashboard({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("maps a malformed 200 body (no children array) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }, 200));
    const out = await loadDashboard({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("ac3_403_forbidden_rethrows_authz_redirect_and_never_paints_children", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "forbidden" }, 403));
    await expect(
      loadDashboard({ apiBase: API, fetch, authz: authz(fetch, redirect) }),
    ).rejects.toBeInstanceOf(AuthzRedirect);
    expect(redirect).toHaveBeenCalledWith("/403");
  });
});

// --- loadCareCard: AC-2 / AC-3 / EDGE-2 / EDGE-3 -----------------------------

describe("loadCareCard", () => {
  const card: ChildCareCard = {
    childId: CHILD_A,
    name: "Nino",
    ageYears: 3,
    photoUrl: null,
    allergies: "peanuts",
    medicalNotes: "asthma inhaler in bag",
    specialNeeds: null,
    preferences: "likes to nap at 1pm",
    inCareSince: "2026-07-03T09:00:00Z",
  };

  it("ac2_returns_sensitive_care_data_for_a_held_child", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(card, 200));
    const out = await loadCareCard(CHILD_A, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", card });
    expect(fetch.mock.calls[0]![0]).toBe(
      `${API}/v1/childcare/dashboard/child/${CHILD_A}`,
    );
  });

  it("ac3_edge3_idor_direct_non_assigned_id_yields_forbidden_with_no_data", async () => {
    // A guessed/non-assigned id → 403; NO card data crosses the wire.
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "forbidden" }, 403));
    const out = await loadCareCard(CHILD_B, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "forbidden" });
  });

  it("edge2_released_child_yields_forbidden_inline_not_a_redirect_to_403", async () => {
    // A child released mid-session no longer matches the scoped predicate → 403,
    // handled INLINE (calm "no longer in your care"), NOT a /403 redirect (ux EDGE-2).
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "forbidden" }, 403));
    const out = await loadCareCard(CHILD_A, { apiBase: API, fetch, authz: authz(fetch, redirect) });
    expect(out).toEqual({ status: "forbidden" });
    expect(redirect).not.toHaveBeenCalled(); // no bounce to /403
  });

  it("session_expiry_401_redirects_to_login_and_rethrows (never paints)", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "session_expired" }, 401));
    await expect(
      loadCareCard(CHILD_A, { apiBase: API, fetch, authz: authz(fetch, redirect) }),
    ).rejects.toBeInstanceOf(AuthzRedirect);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect.mock.calls[0]![0]).toMatch(/^\/login/);
  });

  it("maps a transport fault to error and a malformed body to error", async () => {
    const boom = vi.fn().mockResolvedValue(jsonResponse({ message: "x" }, 500));
    expect((await loadCareCard(CHILD_A, { apiBase: API, fetch: boom, authz: authz(boom) })).status).toBe(
      "error",
    );
    const bad = vi.fn().mockResolvedValue(jsonResponse({ nope: 1 }, 200));
    expect((await loadCareCard(CHILD_A, { apiBase: API, fetch: bad, authz: authz(bad) })).status).toBe(
      "error",
    );
    const net = vi.fn().mockRejectedValue(new Error("network"));
    expect((await loadCareCard(CHILD_A, { apiBase: API, fetch: net, authz: authz(net) })).status).toBe(
      "error",
    );
  });
});

// --- loadActivityFeed: AC-4 recent entries -----------------------------------

describe("loadActivityFeed", () => {
  const entry: ActivityEntry = {
    id: "act-1",
    childId: CHILD_A,
    nanunaId: NANUNA,
    note: "fed lunch",
    createdAt: "2026-07-03T12:00:00Z",
  };

  it("ac4_returns_her_recent_entries_for_the_child", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ entries: [entry] }, 200));
    const out = await loadActivityFeed(CHILD_A, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", entries: [entry] });
    expect(fetch.mock.calls[0]![0]).toBe(
      `${API}/v1/childcare/dashboard/child/${CHILD_A}/activity`,
    );
  });

  it("empty_feed_maps_to_ok_with_empty_array (no activity yet)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ entries: [] }, 200));
    const out = await loadActivityFeed(CHILD_A, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", entries: [] });
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await loadActivityFeed(CHILD_A, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- submitLogActivity: AC-4 -------------------------------------------------

describe("submitLogActivity", () => {
  const entry: ActivityEntry = {
    id: "act-1",
    childId: CHILD_A,
    nanunaId: NANUNA,
    note: "fed lunch",
    createdAt: "2026-07-03T12:00:00Z",
  };

  it("ac4_posts_childId_and_note_only_and_maps_201_to_created", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(entry, 201));
    const out = await submitLogActivity(CHILD_A, "fed lunch", {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "created", entry });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/childcare/activity`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // §3 — the author (nanuna_id) is server-resolved; the body carries ONLY
    // childId + note, never a caregiver id.
    expect(JSON.parse(init.body as string)).toEqual({ childId: CHILD_A, note: "fed lunch" });
  });

  it("edge2_edge3_403_maps_to_forbidden_inline_no_row (released-before-save / not her child)", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "forbidden" }, 403));
    const out = await submitLogActivity(CHILD_A, "note", {
      apiBase: API,
      fetch,
      authz: authz(fetch, redirect),
    });
    expect(out).toEqual({ status: "forbidden" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("maps a 400 (empty note reached server) to invalid", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_request" }, 400));
    const out = await submitLogActivity(CHILD_A, "", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("invalid");
  });

  it("session_expiry_401_redirects_to_login_and_rethrows", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "session_expired" }, 401));
    await expect(
      submitLogActivity(CHILD_A, "note", { apiBase: API, fetch, authz: authz(fetch, redirect) }),
    ).rejects.toBeInstanceOf(AuthzRedirect);
    expect(redirect.mock.calls[0]![0]).toMatch(/^\/login/);
  });

  it("maps a transport fault and a network throw to error", async () => {
    const boom = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    expect(
      (await submitLogActivity(CHILD_A, "n", { apiBase: API, fetch: boom, authz: authz(boom) })).status,
    ).toBe("error");
    const net = vi.fn().mockRejectedValue(new Error("network"));
    expect(
      (await submitLogActivity(CHILD_A, "n", { apiBase: API, fetch: net, authz: authz(net) })).status,
    ).toBe("error");
  });
});
