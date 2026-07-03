import { describe, expect, it, vi } from "vitest";
import { AuthzRedirect } from "../../lib/auth/authz-fetch";
import {
  submitRelease,
  validateConfirmToken,
  type ReleaseResult,
} from "../../lib/childcare/release";

/**
 * FE binding to the MERGED backend childcare release surface (us_child_release,
 * services/api/.../childcare/dto/release.dto.ts + childcare-release.controller.ts):
 *
 *   POST /v1/childcare/release  { childId, confirmToken }   (reception_admin/nanuna, RolesGuard)
 *     -> 200 { result: ReleaseResult }
 *          released         (AC-1/AC-2/AC-4)
 *          already_released (EDGE-2 loser / EDGE-3 idempotent)
 *          refused          (AC-3 / EDGE-1 / EDGE-4 — NEUTRAL, non-disclosing)
 *
 * A refusal is a 200 BUSINESS OUTCOME, not an HTTP error — the controller always
 * answers 200 with a neutral result union and never echoes the token or discloses
 * which check failed (§M+3.5, D-5). Only childId + confirmToken travel on the wire;
 * the child's mother_id is resolved server-side from the in_care custody record (§3).
 *
 * Fetch is injected so the contract mapping is testable without a network/browser
 * (vitest env is node). The operator write routes through authzFetch, so a
 * non-operator (401/403) redirects (and rethrows AuthzRedirect) before any result is
 * painted (threat-model UI gate; the backend RolesGuard + RLS remain authoritative).
 */

const API = "http://api.test";
const CHILD_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TOKEN = "482913";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/childcare/release" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

// --- Client guard (blank/too-short token cannot be submitted) -----------------
// The backend Zod contract requires confirmToken.min(4); matching it here avoids a
// needless 4xx and keeps the "Release" button honest. It NEVER reveals the correct
// code — it only checks the field is non-blank and long enough to be a real token.

describe("validateConfirmToken", () => {
  it("accepts a token of the minimum length or longer", () => {
    expect(validateConfirmToken("4829")).toBeNull();
    expect(validateConfirmToken(TOKEN)).toBeNull();
    expect(validateConfirmToken("  4829  ")).toBeNull(); // trimmed
  });

  it("rejects a blank token with the required key (no request should follow)", () => {
    expect(validateConfirmToken("")).toBe("release.error.tokenRequired");
    expect(validateConfirmToken("   ")).toBe("release.error.tokenRequired");
  });

  it("rejects a too-short token (below the backend min-4 contract)", () => {
    expect(validateConfirmToken("12")).toBe("release.error.tokenRequired");
  });
});

// --- submitRelease: contract mapping ----------------------------------------

describe("submitRelease", () => {
  it("ac1_ac2_ac4_maps_200_released_with_checkout_time", async () => {
    // AC-1 record closed in_care->released; AC-2 authorized by the mother token;
    // AC-4 check_out_at stamped (metering triggered server-side via the event).
    const result: ReleaseResult = {
      status: "released",
      custodyId: "cust-1",
      childId: CHILD_A,
      checkOutAt: "2026-07-02T15:00:00Z",
    };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ result }, 200));

    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });

    expect(out).toEqual({ status: "ok", result });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/childcare/release`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // §3 — only childId + confirmToken on the wire; mother_id is server-resolved.
    expect(JSON.parse(init.body as string)).toEqual({ childId: CHILD_A, confirmToken: TOKEN });
  });

  it("trims the token before sending (a stray desk space never invalidates a good code)", async () => {
    const result: ReleaseResult = {
      status: "released",
      custodyId: "c",
      childId: CHILD_A,
      checkOutAt: "t",
    };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ result }, 200));
    await submitRelease(CHILD_A, `  ${TOKEN}  `, { apiBase: API, fetch, authz: authz(fetch) });
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ childId: CHILD_A, confirmToken: TOKEN });
  });

  it("ac3_edge1_edge4_maps_200_refused_neutrally", async () => {
    // Wrong-mother / wrong-child / expired / reused token — a single NEUTRAL refusal.
    // The body carries NO reason, name, or code; the FE has nothing to disclose.
    const result: ReleaseResult = { status: "refused" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ result }, 200));
    const out = await submitRelease(CHILD_A, "000000", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", result: { status: "refused" } });
  });

  it("edge2_edge3_maps_200_already_released_idempotently", async () => {
    // EDGE-2 concurrent loser / EDGE-3 already-released — neutral, no second check-out.
    const result: ReleaseResult = { status: "already_released", childId: CHILD_A };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ result }, 200));
    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("ok");
    if (out.status === "ok") expect(out.result.status).toBe("already_released");
  });

  it("maps a transport fault (5xx) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("maps a malformed 200 body (no result) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ nope: true }, 200));
    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("maps a 200 body with an unknown result status to error (never guesses)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ result: { status: "weird" } }, 200));
    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  it("maps a thrown network error to error", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("network"));
    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });

  // --- Operator-only route guard (threat-model UI gate) ----------------------
  // A non-operator (e.g. a mother) hitting the release endpoint gets a uniform authz
  // 403. submitRelease must NOT swallow that into the neutral `error` state (which
  // would paint the entry screen as if the request merely failed) — it must let
  // authzFetch redirect to /403 and RETHROW AuthzRedirect so the component stops and
  // never paints a result. Backend RolesGuard + RLS remain authoritative. (tech.md
  // Threat Model; ux.md WCAG "never paint a denial".)

  it("guard403_rethrows_authz_redirect_and_routes_to_403_never_paints_result", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "forbidden" }, 403));
    const deps = {
      apiBase: API,
      fetch,
      authz: { fetch, redirect, currentPath: "/console/childcare/release" },
    };

    await expect(submitRelease(CHILD_A, TOKEN, deps)).rejects.toBeInstanceOf(AuthzRedirect);
    expect(redirect).toHaveBeenCalledWith("/403");
  });

  it("guard401_session_expired_rethrows_authz_redirect_to_login_never_paints_result", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "session_expired" }, 401));
    const deps = {
      apiBase: API,
      fetch,
      authz: { fetch, redirect, currentPath: "/console/childcare/release" },
    };

    await expect(submitRelease(CHILD_A, TOKEN, deps)).rejects.toBeInstanceOf(AuthzRedirect);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect.mock.calls[0]![0]).toMatch(/^\/login/);
  });

  it("never echoes the raw token in the returned outcome (no disclosure surface)", async () => {
    // Defense-in-depth: whatever the outcome, the FE outcome object must not carry
    // the confirm token back to the caller (redaction, §M+2 spirit on the client).
    const result: ReleaseResult = { status: "refused" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ result }, 200));
    const out = await submitRelease(CHILD_A, TOKEN, { apiBase: API, fetch, authz: authz(fetch) });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
  });
});
