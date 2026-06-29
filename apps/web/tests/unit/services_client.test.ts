import { describe, expect, it, vi } from "vitest";
import {
  formatGel,
  gelToTetri,
  listServices,
  parseGelToTetri,
  submitCreateService,
  submitDeactivateService,
  submitReactivateService,
  submitUpdateService,
  tetriToGel,
  toServicePayload,
  validateServiceForm,
  type Service,
  type ServiceFormValues,
} from "../../lib/scheduling/services";

/**
 * FE binding to the MERGED backend scheduling catalog endpoints (us_service_catalog).
 * Fetch is injected so the contract mapping + the GEL<->tetri money seam + the form
 * validation are testable without a network/browser. The role-gated calls route
 * through authzFetch (deps.authz); we pass a no-op redirect since 2xx responses never
 * redirect — the 403→/403 path is covered by the e2e tests against a real 403 body.
 *
 * priceGel is TETRI (integer minor units) on the wire (service.dto.ts §M+1); the
 * operator works in GEL. These tests pin that conversion at the boundary.
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/catalog/services" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const SAMPLE: Service = {
  id: "s1",
  name: "Haircut",
  category: "hair",
  defaultDurationMin: 45,
  priceGel: 5000, // ₾50.00
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};

const VALID_FORM: ServiceFormValues = {
  name: "Haircut",
  category: "hair",
  defaultDurationMin: "45",
  priceGel: "50",
};

// --- Money seam: GEL <-> tetri ----------------------------------------------

describe("money conversion (GEL <-> tetri)", () => {
  it("gelToTetri multiplies by 100 and rounds away float dust", () => {
    expect(gelToTetri(50)).toBe(5000);
    expect(gelToTetri(12.5)).toBe(1250);
    expect(gelToTetri(0.1)).toBe(10); // 0.1*100 = 10.000000000000002 -> rounds to 10
    expect(gelToTetri(0.01)).toBe(1); // boundary minimum (EDGE-2 boundary)
  });

  it("tetriToGel divides by 100", () => {
    expect(tetriToGel(5000)).toBe(50);
    expect(tetriToGel(1)).toBe(0.01);
  });

  it("formatGel renders tetri as a ₾ GEL string with 2 dp (display only)", () => {
    expect(formatGel(5000)).toBe("₾50.00");
    expect(formatGel(1250)).toBe("₾12.50");
    expect(formatGel(1)).toBe("₾0.01");
  });

  it("parseGelToTetri accepts valid GEL and rejects malformed/non-positive (EDGE-2)", () => {
    expect(parseGelToTetri("50")).toBe(5000);
    expect(parseGelToTetri("12.50")).toBe(1250);
    expect(parseGelToTetri("0.01")).toBe(1); // boundary minimum
    expect(parseGelToTetri("12,5")).toBe(1250); // comma decimal (ka locale)
    // Rejections:
    expect(parseGelToTetri("0")).toBeNull();
    expect(parseGelToTetri("-5")).toBeNull();
    expect(parseGelToTetri("abc")).toBeNull();
    expect(parseGelToTetri("")).toBeNull();
    expect(parseGelToTetri("12.345")).toBeNull(); // >2dp
  });
});

// --- Form validation ---------------------------------------------------------

describe("validateServiceForm", () => {
  it("ac1_accepts_a_fully_valid_service", () => {
    expect(validateServiceForm(VALID_FORM)).toEqual({});
  });

  it("requires a non-empty name", () => {
    expect(validateServiceForm({ ...VALID_FORM, name: "   " }).name).toBe(
      "catalog.form.error.nameRequired",
    );
  });

  it("edge1_requires_a_category_from_the_enum", () => {
    expect(validateServiceForm({ ...VALID_FORM, category: "" }).category).toBe(
      "catalog.form.error.categoryRequired",
    );
    expect(
      validateServiceForm({ ...VALID_FORM, category: "massage" as never }).category,
    ).toBe("catalog.form.error.categoryRequired");
  });

  it("requires a positive integer duration hint", () => {
    expect(validateServiceForm({ ...VALID_FORM, defaultDurationMin: "0" }).defaultDurationMin).toBe(
      "catalog.form.error.durationInvalid",
    );
    expect(
      validateServiceForm({ ...VALID_FORM, defaultDurationMin: "1.5" }).defaultDurationMin,
    ).toBe("catalog.form.error.durationInvalid");
    expect(
      validateServiceForm({ ...VALID_FORM, defaultDurationMin: "x" }).defaultDurationMin,
    ).toBe("catalog.form.error.durationInvalid");
  });

  it("edge2_rejects_non_positive_or_malformed_price", () => {
    expect(validateServiceForm({ ...VALID_FORM, priceGel: "0" }).priceGel).toBe(
      "catalog.form.error.priceInvalid",
    );
    expect(validateServiceForm({ ...VALID_FORM, priceGel: "-1" }).priceGel).toBe(
      "catalog.form.error.priceInvalid",
    );
    expect(validateServiceForm({ ...VALID_FORM, priceGel: "abc" }).priceGel).toBe(
      "catalog.form.error.priceInvalid",
    );
  });
});

describe("toServicePayload", () => {
  it("converts the GEL price to tetri and trims the name", () => {
    expect(toServicePayload({ ...VALID_FORM, name: "  Haircut  ", priceGel: "50" })).toEqual({
      name: "Haircut",
      category: "hair",
      defaultDurationMin: 45,
      priceGel: 5000,
    });
  });
});

// --- List --------------------------------------------------------------------

describe("listServices", () => {
  it("returns services and forwards the status filter (AC-3/AC-5 list semantics)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ services: [SAMPLE] }));
    const out = await listServices({ status: "inactive" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", services: [SAMPLE] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/services?status=inactive`);
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listServices({ status: "active" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- Create ------------------------------------------------------------------

describe("submitCreateService", () => {
  it("ac1_posts_tetri_price_and_maps_created", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(SAMPLE, 201));
    const out = await submitCreateService(toServicePayload(VALID_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "created", service: SAMPLE });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/services`);
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toEqual({ name: "Haircut", category: "hair", defaultDurationMin: 45, priceGel: 5000 });
  });

  it("edge2_maps_a_400_to_validation_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "bad" }, 400));
    const out = await submitCreateService(toServicePayload(VALID_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("validation_error");
  });
});

// --- Edit --------------------------------------------------------------------

describe("submitUpdateService", () => {
  it("ac2_patches_and_maps_updated", async () => {
    const updated = { ...SAMPLE, priceGel: 6000 };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(updated));
    const out = await submitUpdateService(
      { id: "s1", payload: { ...toServicePayload(VALID_FORM), priceGel: 6000 } },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "updated", service: updated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/services/s1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
  });

  it("maps a 404 to not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "not_found" }, 404));
    const out = await submitUpdateService(
      { id: "ghost", payload: toServicePayload(VALID_FORM) },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("not_found");
  });
});

// --- Deactivate / Reactivate -------------------------------------------------

describe("submitDeactivateService", () => {
  it("ac3_deletes_soft_and_maps_ok_with_inactive_service", async () => {
    const deactivated = { ...SAMPLE, active: false };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(deactivated));
    const out = await submitDeactivateService({ id: "s1" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", service: deactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/services/s1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("DELETE");
  });

  it("maps a 404 to not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    const out = await submitDeactivateService({ id: "ghost" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("not_found");
  });
});

describe("submitReactivateService", () => {
  it("ac5_posts_activate_and_maps_ok_with_active_service", async () => {
    const reactivated = { ...SAMPLE, active: true };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(reactivated));
    const out = await submitReactivateService({ id: "s1" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", service: reactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/scheduling/services/s1/activate`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });
});
