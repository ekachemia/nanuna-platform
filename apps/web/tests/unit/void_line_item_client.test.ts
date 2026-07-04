import { describe, expect, it, vi } from "vitest";
import {
  voidLineItem,
  type VoidChargeOutcome,
} from "../../lib/billing/line-items";
import type { LineItemDto } from "../../lib/billing/line-items";

/**
 * FE binding to the MERGED backend billing VOID surface (us_void_line_item)
 * against services/api/.../billing/void-line-item.controller.ts +
 * dto/line-item.dto.ts:
 *
 *   POST /v1/billing/line-items/:id/void  { reason }
 *        -> 200 { lineItem, voided }              (AC-1 real void; AC-5 no-op = voided:false)
 *        -> 409 { status:'visit_settled' }        (AC-3/EDGE-1 post-settlement → refund path)
 *        -> 404 { status:'line_item_not_found' }
 *        -> 404 { status:'visit_not_found' }
 *        -> 403 { status:'forbidden' }            (AC-5 non-operator — authzFetch → /403; not exercised here)
 *
 * Fetch is injected so the contract mapping is testable without a network/browser.
 * The reason is required + trimmed non-empty by the BACKEND Zod (authoritative);
 * the client sends the trimmed reason in the body and the actor (voided_by) is the
 * session, never client input (§3). amountGel is TETRI on the wire (§M+1).
 */
const API = "http://api.test";
const LINE_ITEM_ID = "li-1";
const VISIT_ID = "v-1";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/visits/v-1" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const VOIDED_ITEM: LineItemDto = {
  id: LINE_ITEM_ID,
  visitId: VISIT_ID,
  type: "cafe",
  sourceRef: "c1",
  description: "Latte",
  quantity: 1,
  amountGel: 850, // ₾8.50
  voidedAt: "2026-07-02T11:00:00Z",
  voidedBy: "op1",
  voidReason: "Wrong item",
  createdAt: "2026-07-02T10:05:00Z",
};

describe("voidLineItem", () => {
  it("ac1_void_maps_200_voided_true_and_sends_reason_only", async () => {
    let body: Record<string, unknown> | null = null;
    const fetch = vi.fn().mockImplementation((_url, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return Promise.resolve(jsonResponse({ lineItem: VOIDED_ITEM, voided: true }, 200));
    });
    const out = await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "Wrong item" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "voided", lineItem: VOIDED_ITEM, voided: true });
    // The POST hits the void endpoint keyed on the LINE-ITEM id (not the visit id).
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/line-items/${LINE_ITEM_ID}/void`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
    // Only the reason travels — the actor (voided_by) is server-derived (§3).
    expect(body).toEqual({ reason: "Wrong item" });
  });

  it("ac1_trims_the_reason_before_sending", async () => {
    let body: Record<string, unknown> | null = null;
    const fetch = vi.fn().mockImplementation((_url, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return Promise.resolve(jsonResponse({ lineItem: VOIDED_ITEM, voided: true }, 200));
    });
    await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "  Wrong item  " },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(body).toEqual({ reason: "Wrong item" });
  });

  it("ac5_revoid_maps_200_voided_false_idempotent_noop", async () => {
    // Re-voiding an already-voided item ⇒ voided:false, original metadata preserved,
    // never an error (AC-5, EDGE-4).
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ lineItem: VOIDED_ITEM, voided: false }, 200));
    const out = await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "again" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("voided");
    expect((out as Extract<VoidChargeOutcome, { status: "voided" }>).voided).toBe(false);
    expect((out as Extract<VoidChargeOutcome, { status: "voided" }>).lineItem).toEqual(VOIDED_ITEM);
  });

  it("ac3_void_on_settled_visit_maps_to_visit_settled", async () => {
    // Post-settlement correction is a refund, not a void (AC-3, EDGE-1).
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "visit_settled" }, 409));
    const out = await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "too late" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "visit_settled" });
  });

  it("maps 404 line_item_not_found to error", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "line_item_not_found" }, 404));
    const out = await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "x" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "x" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });

  it("maps a malformed 200 body (no lineItem) to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ voided: true }, 200));
    const out = await voidLineItem(
      { lineItemId: LINE_ITEM_ID, reason: "x" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });
});
