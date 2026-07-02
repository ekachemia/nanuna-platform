import { describe, expect, it, vi } from "vitest";
import {
  formatGel,
  gelToTetri,
  listCatalogItems,
  parseGelToTetri,
  submitCreateCatalogItem,
  submitDeactivateCatalogItem,
  submitReactivateCatalogItem,
  submitUpdateCatalogItem,
  tetriToGel,
  toCatalogItemPayload,
  validateCatalogItemForm,
  type CatalogItem,
  type CatalogItemFormValues,
} from "../../lib/billing/catalog-items";

/**
 * FE binding to the MERGED backend billing café/retail catalog endpoints
 * (us_cafe_retail_catalog). Fetch is injected so the contract mapping + the GEL<->tetri
 * money seam + the form validation are testable without a network/browser. The
 * role-gated calls route through authzFetch (deps.authz); we pass a no-op redirect since
 * 2xx responses never redirect — the 403→/403 path is covered by the e2e tests.
 *
 * priceGel is TETRI (integer minor units) on the wire (catalog-item.dto.ts §M+1); the
 * operator works in GEL. These tests pin that conversion at the boundary. Removal is a
 * soft PATCH { active: false } — there is NO DELETE (D-2).
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/catalog/cafe-retail" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const LATTE: CatalogItem = {
  id: "c1",
  kind: "cafe",
  name: "Latte",
  priceGel: 850, // ₾8.50
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};

const VALID_FORM: CatalogItemFormValues = {
  kind: "cafe",
  name: "Latte",
  priceGel: "8.50",
};

// --- Money seam: GEL <-> tetri (no float drift) ------------------------------

describe("money conversion (GEL <-> tetri)", () => {
  it("gelToTetri multiplies by 100 and rounds away float dust", () => {
    expect(gelToTetri(8.5)).toBe(850);
    expect(gelToTetri(50)).toBe(5000);
    expect(gelToTetri(0.1)).toBe(10); // 0.1*100 = 10.000000000000002 -> rounds to 10
    expect(gelToTetri(0.01)).toBe(1); // boundary minimum
  });

  it("tetriToGel divides by 100", () => {
    expect(tetriToGel(850)).toBe(8.5);
    expect(tetriToGel(1)).toBe(0.01);
  });

  it("formatGel renders tetri as a ₾ GEL string with 2 dp (display only)", () => {
    expect(formatGel(850)).toBe("₾8.50");
    expect(formatGel(5000)).toBe("₾50.00");
    expect(formatGel(1)).toBe("₾0.01");
  });

  it("parseGelToTetri accepts valid GEL and rejects malformed/non-positive (EDGE-4)", () => {
    expect(parseGelToTetri("8.50")).toBe(850);
    expect(parseGelToTetri("50")).toBe(5000);
    expect(parseGelToTetri("0.01")).toBe(1); // boundary minimum
    expect(parseGelToTetri("8,50")).toBe(850); // comma decimal (ka locale)
    // Rejections:
    expect(parseGelToTetri("0")).toBeNull();
    expect(parseGelToTetri("-5")).toBeNull();
    expect(parseGelToTetri("abc")).toBeNull();
    expect(parseGelToTetri("")).toBeNull();
    expect(parseGelToTetri("8.505")).toBeNull(); // >2dp
  });
});

// --- Form validation (AC-1 / EDGE-4) -----------------------------------------

describe("validateCatalogItemForm", () => {
  it("ac1_accepts_a_fully_valid_item", () => {
    expect(validateCatalogItemForm(VALID_FORM)).toEqual({});
    expect(validateCatalogItemForm({ ...VALID_FORM, kind: "retail" })).toEqual({});
  });

  it("edge4_requires_a_kind_from_the_enum", () => {
    expect(validateCatalogItemForm({ ...VALID_FORM, kind: "" }).kind).toBe(
      "cafeCatalog.form.error.kindRequired",
    );
    expect(
      validateCatalogItemForm({ ...VALID_FORM, kind: "grocery" as never }).kind,
    ).toBe("cafeCatalog.form.error.kindRequired");
  });

  it("edge4_requires_a_non_blank_name", () => {
    expect(validateCatalogItemForm({ ...VALID_FORM, name: "   " }).name).toBe(
      "cafeCatalog.form.error.nameRequired",
    );
    expect(validateCatalogItemForm({ ...VALID_FORM, name: "" }).name).toBe(
      "cafeCatalog.form.error.nameRequired",
    );
  });

  it("edge4_rejects_non_positive_or_malformed_price", () => {
    expect(validateCatalogItemForm({ ...VALID_FORM, priceGel: "0" }).priceGel).toBe(
      "cafeCatalog.form.error.priceInvalid",
    );
    expect(validateCatalogItemForm({ ...VALID_FORM, priceGel: "-1" }).priceGel).toBe(
      "cafeCatalog.form.error.priceInvalid",
    );
    expect(validateCatalogItemForm({ ...VALID_FORM, priceGel: "abc" }).priceGel).toBe(
      "cafeCatalog.form.error.priceInvalid",
    );
  });
});

describe("toCatalogItemPayload", () => {
  it("ac1_converts_the_gel_price_to_tetri_and_trims_the_name", () => {
    expect(toCatalogItemPayload({ kind: "cafe", name: "  Latte  ", priceGel: "8.50" })).toEqual({
      kind: "cafe",
      name: "Latte",
      priceGel: 850,
    });
  });

  it("throws when called on invalid values (callers validate first)", () => {
    expect(() => toCatalogItemPayload({ ...VALID_FORM, priceGel: "0" })).toThrow();
  });
});

// --- List (AC-4: active filter maps to ?active=) -----------------------------

describe("listCatalogItems", () => {
  it("ac4_active_filter_requests_active_only", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ catalogItems: [LATTE] }));
    const out = await listCatalogItems({ filter: "active" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", items: [LATTE] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items?active=true`);
  });

  it("inactive filter requests active=false", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ catalogItems: [] }));
    await listCatalogItems({ filter: "inactive" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items?active=false`);
  });

  it("all filter omits the query param (active + inactive)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ catalogItems: [LATTE] }));
    await listCatalogItems({ filter: "all" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items`);
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listCatalogItems({ filter: "active" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- Create (AC-1) -----------------------------------------------------------

describe("submitCreateCatalogItem", () => {
  it("ac1_posts_tetri_price_and_maps_created", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(LATTE, 201));
    const out = await submitCreateCatalogItem(toCatalogItemPayload(VALID_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "created", item: LATTE });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items`);
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toEqual({ kind: "cafe", name: "Latte", priceGel: 850 });
  });

  it("edge4_maps_a_400_to_validation_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "bad" }, 400));
    const out = await submitCreateCatalogItem(toCatalogItemPayload(VALID_FORM), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("validation_error");
  });
});

// --- Edit (AC-2) -------------------------------------------------------------

describe("submitUpdateCatalogItem", () => {
  it("ac2_patches_name_and_price_and_maps_updated", async () => {
    const updated = { ...LATTE, priceGel: 900 };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(updated));
    const out = await submitUpdateCatalogItem(
      { id: "c1", payload: { name: "Latte", priceGel: 900 } },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "updated", item: updated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items/c1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    // Only content fields — never `active` (activation is a distinct mutation, AC-2/AC-3).
    expect(sent).toEqual({ name: "Latte", priceGel: 900 });
  });

  it("maps a 404 to not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "not_found" }, 404));
    const out = await submitUpdateCatalogItem(
      { id: "ghost", payload: { name: "X", priceGel: 100 } },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("not_found");
  });
});

// --- Deactivate / Reactivate (soft PATCH — no DELETE, D-2) --------------------

describe("submitDeactivateCatalogItem", () => {
  it("ac3_patches_active_false_soft_and_maps_ok_with_inactive_item", async () => {
    const deactivated = { ...LATTE, active: false };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(deactivated));
    const out = await submitDeactivateCatalogItem({ id: "c1" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", item: deactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items/c1`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("PATCH"); // never DELETE (D-2)
    expect(JSON.parse(init.body as string)).toEqual({ active: false });
  });

  it("maps a 404 to not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    const out = await submitDeactivateCatalogItem({ id: "ghost" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("not_found");
  });
});

describe("submitReactivateCatalogItem", () => {
  it("edge2_patches_active_true_and_maps_ok_with_active_item", async () => {
    const reactivated = { ...LATTE, active: true };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(reactivated));
    const out = await submitReactivateCatalogItem({ id: "c1" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", item: reactivated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/catalog-items/c1`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ active: true });
  });
});
