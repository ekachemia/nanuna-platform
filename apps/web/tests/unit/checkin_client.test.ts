import { describe, expect, it, vi } from "vitest";
import { AuthzRedirect } from "../../lib/auth/authz-fetch";
import {
  allBlocked,
  partitionResults,
  submitCheckin,
  validateChildIds,
  type CheckinChildResult,
} from "../../lib/childcare/checkin";

/**
 * FE binding to the MERGED backend childcare check-in surface (us_child_checkin_assign,
 * services/api/.../childcare/dto/checkin.dto.ts):
 *
 *   POST /v1/childcare/checkin  { childIds }   (reception_admin/nanuna, RolesGuard)
 *     -> 200 { visitId, results: CheckinChildResult[] }   (AC-1..AC-5; per-child outcome)
 *     -> 409 { status: 'no_open_visit' }                  (EDGE-3, whole-request refusal)
 *
 * Fetch is injected so the contract mapping is testable without a network/browser
 * (vitest env is node). Only childIds travel on the wire — mother_id, the open
 * visit_id, and the assigned nanuna_id are ALL resolved server-side (§3); the body
 * never carries them. The operator write routes through authzFetch, so a
 * non-operator (403) redirects to /403 before any result is painted (threat model
 * UI gate; the backend RolesGuard + RLS remain the authoritative enforcement).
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

const noAuthz = { redirect: vi.fn(), currentPath: "/console/childcare/checkin" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

// --- Client guard (empty selection cannot be submitted) ----------------------

describe("validateChildIds", () => {
  it("accepts a non-empty selection", () => {
    expect(validateChildIds([CHILD_A])).toBeNull();
    expect(validateChildIds([CHILD_A, CHILD_B])).toBeNull();
  });

  it("rejects an empty selection with the required key (no request should follow)", () => {
    expect(validateChildIds([])).toBe("checkin.error.noneSelected");
  });
});

// --- submitCheckin: contract mapping ----------------------------------------

describe("submitCheckin", () => {
  it("ac1_ac2_maps_200_checked_in_with_assigned_nanuna_and_time", async () => {
    // AC-1 in_care custody row on the open visit; AC-2 a Nanuna auto-assigned.
    const result: CheckinChildResult = {
      childId: CHILD_A,
      status: "checked_in",
      custodyId: "cust-1",
      nanunaId: NANUNA,
      checkInAt: "2026-07-02T10:00:00Z",
    };
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visitId: "v1", results: [result] }, 200));

    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });

    expect(out).toEqual({ status: "ok", response: { visitId: "v1", results: [result] } });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/childcare/checkin`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // §3 — ONLY childIds travel; mother_id / visit_id / nanuna_id are server-resolved.
    expect(JSON.parse(init.body as string)).toEqual({ childIds: [CHILD_A] });
  });

  it("ac3_edge4_maps_ratio_cap_reached_result", async () => {
    const result: CheckinChildResult = { childId: CHILD_A, status: "ratio_cap_reached" };
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visitId: "v1", results: [result] }, 200));
    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("ok");
    if (out.status === "ok") expect(out.response.results[0]).toEqual(result);
  });

  it("ac4_edge2_maps_already_in_care_result", async () => {
    const result: CheckinChildResult = { childId: CHILD_A, status: "already_in_care" };
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visitId: "v1", results: [result] }, 200));
    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("ok");
    if (out.status === "ok") expect(out.response.results[0]!.status).toBe("already_in_care");
  });

  it("ac5_maps_per_child_results_independently_some_ok_some_blocked", async () => {
    // AC-5 — each child resolves on its own; a partial block does not fail the batch.
    const results: CheckinChildResult[] = [
      { childId: CHILD_A, status: "checked_in", custodyId: "c1", nanunaId: NANUNA, checkInAt: "t" },
      { childId: CHILD_B, status: "ratio_cap_reached" },
    ];
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visitId: "v1", results }, 200));
    const out = await submitCheckin([CHILD_A, CHILD_B], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("ok");
    if (out.status === "ok") expect(out.response.results).toHaveLength(2);
  });

  it("maps child_archived and not_found results verbatim", async () => {
    const results: CheckinChildResult[] = [
      { childId: CHILD_A, status: "child_archived" },
      { childId: CHILD_B, status: "not_found" },
    ];
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ visitId: "v1", results }, 200));
    const out = await submitCheckin([CHILD_A, CHILD_B], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("ok");
    if (out.status === "ok") {
      expect(out.response.results.map((r) => r.status)).toEqual(["child_archived", "not_found"]);
    }
  });

  it("edge3_maps_409_no_open_visit_whole_request_refusal", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "no_open_visit" }, 409));
    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("no_open_visit");
  });

  it("maps a transport fault (5xx) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("maps a malformed 200 body (no results array) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ visitId: "v1" }, 200));
    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("maps a thrown network error to error", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("network"));
    const out = await submitCheckin([CHILD_A], { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  // --- Operator-only route guard (threat-model UI gate) ----------------------
  // A non-operator (e.g. a mother) hitting the check-in endpoint gets a uniform
  // authz 403. submitCheckin must NOT swallow that into the neutral `error` state
  // (which would paint the entry screen as if the request merely failed) — it must
  // let authzFetch redirect to /403 and RETHROW AuthzRedirect so the component
  // stops and never paints a result. The backend RolesGuard + RLS remain the
  // authoritative enforcement; this is the FE defense-in-depth gate. (tech.md
  // Threat Model — IDOR/sensitive-data leak; ux.md WCAG "never paint a denial".)

  it("guard403_rethrows_authz_redirect_and_routes_to_403_never_paints_result", async () => {
    const redirect = vi.fn();
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "forbidden" }, 403));
    const deps = {
      apiBase: API,
      fetch,
      authz: { fetch, redirect, currentPath: "/console/childcare/checkin" },
    };

    // The redirect is authoritative: submitCheckin re-throws so the caller stops
    // rendering — it never resolves to an { status: "ok" | "error" } outcome.
    await expect(submitCheckin([CHILD_A], deps)).rejects.toBeInstanceOf(AuthzRedirect);
    expect(redirect).toHaveBeenCalledWith("/403");
  });

  it("guard401_session_expired_rethrows_authz_redirect_to_login_never_paints_result", async () => {
    const redirect = vi.fn();
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "session_expired" }, 401));
    const deps = {
      apiBase: API,
      fetch,
      authz: { fetch, redirect, currentPath: "/console/childcare/checkin" },
    };

    await expect(submitCheckin([CHILD_A], deps)).rejects.toBeInstanceOf(AuthzRedirect);
    // Session-expiry routes to login (return-to preserved), not /403.
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect.mock.calls[0]![0]).toMatch(/^\/login/);
  });
});

// --- Result partitioning (drives the result UI: assigned vs blocked) ---------

describe("partitionResults / allBlocked", () => {
  const assigned: CheckinChildResult = {
    childId: CHILD_A,
    status: "checked_in",
    custodyId: "c1",
    nanunaId: NANUNA,
    checkInAt: "t",
  };
  const capped: CheckinChildResult = { childId: CHILD_B, status: "ratio_cap_reached" };
  const already: CheckinChildResult = { childId: CHILD_B, status: "already_in_care" };

  it("splits checked_in from every blocked outcome", () => {
    const { checkedIn, blocked } = partitionResults([assigned, capped]);
    expect(checkedIn).toEqual([assigned]);
    expect(blocked).toEqual([capped]);
  });

  it("allBlocked is the whole-screen cap block ONLY when every child is ratio_cap_reached (AC-3)", () => {
    expect(allBlocked([capped])).toBe(true);
    expect(allBlocked([capped, capped])).toBe(true);
    // A non-cap blocked outcome (already_in_care) is an itemized result, not the cap block.
    expect(allBlocked([already])).toBe(false);
    expect(allBlocked([capped, already])).toBe(false);
    expect(allBlocked([assigned, capped])).toBe(false);
    expect(allBlocked([assigned])).toBe(false);
    expect(allBlocked([])).toBe(false);
  });
});
