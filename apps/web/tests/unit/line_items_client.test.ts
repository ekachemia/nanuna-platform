import { describe, expect, it, vi } from "vitest";
import {
  formatGel,
  listLineItems,
  postCharge,
  type LineItemDto,
} from "../../lib/billing/line-items";

/**
 * FE binding to the MERGED backend billing line-items surface (us_post_charges):
 *   GET  /v1/billing/visits/:id/line-items -> LineItemDto[]   (the tab)
 *   POST /v1/billing/visits/:id/line-items { catalogItemId, quantity } -> 201 LineItemDto (AC-1)
 *
 * Fetch is injected so the contract mapping + the tetri→GEL money seam are testable
 * without a network/browser. The role-gated calls route through authzFetch
 * (deps.authz); we pass a no-op redirect since 2xx/404/409 responses never redirect
 * — the 403→/403 path is covered by e2e against a real 403 body.
 *
 * amountGel is TETRI (integer minor units) on the wire (line-item.dto.ts §M+1); the
 * per-row amount is SNAPSHOTTED at post (D-3). Reception café/retail posts are explicit
 * operator actions and may legitimately repeat (two coffees) — the FE never de-dupes
 * a reception post (EDGE-2). Failure modes map to distinct outcomes so the picker can
 * surface the right notice: 409 visit_not_open (EDGE-3), 409/404 item_unavailable (EDGE-4).
 */
const API = "http://api.test";
const VISIT_ID = "v1";
const CATALOG_ITEM_ID = "c1";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/visits/v1" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const CAFE_LINE: LineItemDto = {
  id: "li1",
  visitId: VISIT_ID,
  type: "cafe",
  sourceRef: CATALOG_ITEM_ID,
  description: "Latte",
  quantity: 1,
  amountGel: 850, // ₾8.50, snapshotted at post (D-3)
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  createdAt: "2026-07-02T10:05:00Z",
};

const SERVICE_LINE: LineItemDto = {
  id: "li2",
  visitId: VISIT_ID,
  type: "service",
  sourceRef: "booking-1",
  description: "Massage",
  quantity: 1,
  amountGel: 5000,
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  createdAt: "2026-07-02T10:06:00Z",
};

// --- Money seam reuse: tetri -> GEL display (§M+1) ---------------------------

describe("money display reuse (tetri → GEL)", () => {
  it("formatGel renders tetri as a ₾ GEL string with 2 dp, no float drift", () => {
    expect(formatGel(0)).toBe("₾0.00");
    expect(formatGel(850)).toBe("₾8.50");
    expect(formatGel(10)).toBe("₾0.10"); // 0.1 float trap
    expect(formatGel(1005)).toBe("₾10.05"); // 10.05 float trap
  });
});

// --- List the line items on a visit (the tab) -------------------------------

describe("listLineItems", () => {
  it("lists the visit's line items (all four types accrue to one tab, §1)", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse([CAFE_LINE, SERVICE_LINE], 200));
    const out = await listLineItems(
      { visitId: VISIT_ID },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "ok", items: [CAFE_LINE, SERVICE_LINE] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/visits/v1/line-items`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("GET");
  });

  it("maps an empty tab to ok with no items (not an error)", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse([], 200));
    const out = await listLineItems(
      { visitId: VISIT_ID },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "ok", items: [] });
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listLineItems(
      { visitId: VISIT_ID },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });
});

// --- Post a café/retail charge (AC-1, EDGE-2/3/4) ---------------------------

describe("postCharge", () => {
  it("ac1_maps_201_to_posted_with_the_created_line_item", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(CAFE_LINE, 201));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 1 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "posted", lineItem: CAFE_LINE });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/visits/v1/line-items`);
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    // Only the catalog item + quantity travel; the PRICE is snapshotted server-side
    // from the catalog row (D-3) — the body never carries a price.
    expect(JSON.parse(init.body as string)).toEqual({
      catalogItemId: CATALOG_ITEM_ID,
      quantity: 1,
    });
  });

  it("sends the operator-chosen quantity (D-5 one row, amount = price × qty server-side)", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ...CAFE_LINE, quantity: 3, amountGel: 2550 }, 201));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 3 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("posted");
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      catalogItemId: CATALOG_ITEM_ID,
      quantity: 3,
    });
  });

  it("edge3_maps_409_visit_not_open_to_visit_not_open (charge lost the race to close)", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "visit_not_open" }, 409));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 1 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("visit_not_open");
  });

  it("edge4_maps_409_item_unavailable_to_item_unavailable (deactivated SKU)", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "item_unavailable" }, 409));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 1 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("item_unavailable");
  });

  it("edge4_maps_404_item_unavailable_to_item_unavailable (item gone from catalog)", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "item_unavailable" }, 404));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 1 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("item_unavailable");
  });

  it("maps a 404 visit_not_found to visit_not_open (no tab to attach to)", async () => {
    // The tab is only reachable for an open visit; a missing visit is surfaced the same
    // way as a non-open one to the operator (the picker closes back to the tab).
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "visit_not_found" }, 404));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 1 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("visit_not_open");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await postCharge(
      { visitId: VISIT_ID, catalogItemId: CATALOG_ITEM_ID, quantity: 1 },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });
});
