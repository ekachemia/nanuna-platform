import { describe, expect, it, vi } from "vitest";
import {
  formatGel,
  getOwnVisit,
  openVisit,
  tetriToGel,
  validateMotherId,
  type VisitDto,
} from "../../lib/billing/visits";

/**
 * FE binding to the MERGED backend billing VISIT surface (us_open_visit).
 * Fetch is injected so the contract mapping + the tetri→GEL money seam + the
 * mother-id guard are testable without a network/browser. The role-gated calls
 * route through authzFetch (deps.authz); we pass a no-op redirect since 2xx/404
 * responses never redirect — the 403→/403 path is covered by e2e against a real
 * 403 body.
 *
 * totalGel is TETRI (integer minor units) on the wire (visit.dto.ts §M+1); a
 * freshly opened tab is 0 → "₾0.00" (EDGE-4). Open is idempotent: 201⇒opened
 * (created:true), 200⇒reused (created:false), never an error (D-3).
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/today" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";

const OPEN_VISIT: VisitDto = {
  id: "v1",
  motherId: MOTHER_ID,
  status: "open",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 0, // ₾0.00 at open (EDGE-4)
  paymentMethod: null,
  settledAt: null,
  settledBy: null,
};

// --- Money seam: tetri -> GEL display ---------------------------------------

describe("money display (tetri → GEL)", () => {
  it("tetriToGel divides by 100", () => {
    expect(tetriToGel(0)).toBe(0);
    expect(tetriToGel(5000)).toBe(50);
    expect(tetriToGel(1)).toBe(0.01);
  });

  it("edge4_formatGel_renders_zero_as_₾0.00_at_open", () => {
    expect(formatGel(0)).toBe("₾0.00");
  });

  it("formatGel renders tetri as a ₾ GEL string with 2 dp (display only)", () => {
    expect(formatGel(5000)).toBe("₾50.00");
    expect(formatGel(1250)).toBe("₾12.50");
    expect(formatGel(1)).toBe("₾0.01");
  });

  // verify-added — boundary-value analysis on the tetri→GEL conversion. The task calls out "no float
  // drift": tetri that divide to classic IEEE-754 traps (0.10, 10.05) or that leave a single trailing
  // zero must still render exactly 2 dp with no drift. Integer-minor-units is the correct money model
  // (§M+1); these lock that the display seam never leaks a rounding error to the tab.
  it("verify_formatGel_no_float_drift_on_boundary_tetri", () => {
    expect(formatGel(10)).toBe("₾0.10"); // single trailing zero (0.1 is a float trap)
    expect(formatGel(105)).toBe("₾1.05"); // 1.05 is not exactly representable
    expect(formatGel(999)).toBe("₾9.99"); // just below a whole GEL
    expect(formatGel(1005)).toBe("₾10.05"); // 10.05 float-representation trap
    expect(formatGel(100)).toBe("₾1.00"); // one whole GEL
    expect(formatGel(12345)).toBe("₾123.45"); // multi-digit fraction
    expect(formatGel(100000000)).toBe("₾1000000.00"); // large tab, no exponent / grouping surprise
  });

  it("verify_tetriToGel_no_float_drift_on_boundary_tetri", () => {
    expect(tetriToGel(10)).toBeCloseTo(0.1, 10);
    expect(tetriToGel(105)).toBeCloseTo(1.05, 10);
    expect(tetriToGel(999)).toBeCloseTo(9.99, 10);
    expect(tetriToGel(12345)).toBeCloseTo(123.45, 10);
  });
});

// --- Mother-id guard (AC-4 client-side) -------------------------------------

describe("validateMotherId", () => {
  it("accepts a well-formed uuid", () => {
    expect(validateMotherId(MOTHER_ID)).toBeNull();
    expect(validateMotherId(`  ${MOTHER_ID}  `)).toBeNull();
  });

  it("requires a value and rejects a non-uuid", () => {
    expect(validateMotherId("")).toBe("today.mother.error.required");
    expect(validateMotherId("   ")).toBe("today.mother.error.required");
    expect(validateMotherId("not-a-uuid")).toBe("today.mother.error.invalid");
  });
});

// --- Open (or reuse) the mother's single open visit -------------------------

describe("openVisit", () => {
  it("ac1_maps_201_created_true_to_opened", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visit: OPEN_VISIT, created: true }, 201));
    const out = await openVisit({ motherId: MOTHER_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "opened", visit: OPEN_VISIT });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/visits`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // Only motherId travels; the operator (opened_by) is derived server-side from the session (§3).
    expect(JSON.parse(init.body as string)).toEqual({ motherId: MOTHER_ID });
  });

  it("ac2_maps_200_created_false_to_reused_no_error", async () => {
    // The reuse path returns the LIVE open visit (may already carry a total), never a 500 (AC-3/D-3).
    const live = { ...OPEN_VISIT, totalGel: 3400 };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ visit: live, created: false }, 200));
    const out = await openVisit({ motherId: MOTHER_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "reused", visit: live });
  });

  it("edge3_maps_404_to_unknown_mother_no_visit", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "unknown_mother" }, 404));
    const out = await openVisit({ motherId: MOTHER_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("unknown_mother");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await openVisit({ motherId: MOTHER_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- Mother reads her own open tab ------------------------------------------

describe("getOwnVisit", () => {
  it("maps 200 to open with her own visit", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(OPEN_VISIT, 200));
    const out = await getOwnVisit({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "open", visit: OPEN_VISIT });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/visits/me`);
  });

  it("maps 404 to none (no open visit — friendly empty, not an error)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    const out = await getOwnVisit({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("none");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await getOwnVisit({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});
