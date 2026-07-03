import { describe, expect, it, vi } from "vitest";
import {
  closeVisit,
  markVisitPaid,
  type CloseVisitOutcome,
  type MarkPaidOutcome,
} from "../../lib/billing/close-visit";
import type { VisitDto } from "../../lib/billing/visits";

/**
 * FE binding to the MERGED backend billing CLOSE + desk MARK-PAID surface (us_close_visit).
 * Fetch is injected so the contract mapping is testable without a network/browser. The
 * role/ownership-gated calls route through authzFetch (deps.authz); 2xx/409 responses never
 * redirect — the 403→/403 path is exercised by e2e against a real forbidden body.
 *
 * totalGel is TETRI (integer minor units) on the wire (§M+1). The §10 lifecycle is
 * open → closed → settled; close is operator-only, mark-paid is mother-own OR operator (D-6).
 */
const API = "http://api.test";
const VISIT_ID = "v-1";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/visits/v-1" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const CLOSED_VISIT: VisitDto = {
  id: VISIT_ID,
  motherId: "11111111-1111-1111-1111-111111111111",
  status: "closed",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: "2026-07-02T12:00:00Z",
  closedBy: "op1",
  totalGel: 4500, // ₾45.00 finalized
  paymentMethod: null,
  settledAt: null,
  settledBy: null,
};

const SETTLED_VISIT: VisitDto = {
  ...CLOSED_VISIT,
  status: "settled",
  paymentMethod: "desk",
  settledAt: "2026-07-02T12:05:00Z",
  settledBy: "op1",
};

// --- Close (open → closed) — operator-only -----------------------------------

describe("closeVisit", () => {
  it("ac1_close_finalizes_total_and_maps_200_closed_true", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visit: CLOSED_VISIT, totalGel: 4500, closed: true }, 200));
    const out = await closeVisit({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "closed", visit: CLOSED_VISIT, totalGel: 4500, closed: true });
    // The POST hits the close endpoint; the actor (closed_by) is server-derived — no body needed.
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/visits/${VISIT_ID}/close`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });

  it("ac4_close_zero_total_visit_maps_closed_true_total_zero", async () => {
    // A visit with no non-voided items closes to ₾0.00 (AC-4).
    const zero = { ...CLOSED_VISIT, totalGel: 0 };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ visit: zero, totalGel: 0, closed: true }, 200));
    const out = await closeVisit({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "closed", visit: zero, totalGel: 0, closed: true });
  });

  it("ac5_reclose_on_non_open_visit_is_idempotent_noop_closed_false", async () => {
    // Re-close on an already-closed/settled visit ⇒ closed:false, no re-sum, never an error (EDGE-5).
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visit: SETTLED_VISIT, totalGel: 4500, closed: false }, 200));
    const out = await closeVisit({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("closed");
    expect((out as Extract<CloseVisitOutcome, { status: "closed" }>).closed).toBe(false);
  });

  it("ac3_children_in_care_409_maps_to_blocker_naming_children", async () => {
    // The §10 safety gate — close blocked; children still in care are NAMED (AC-3, EDGE-1).
    const children = [
      { childId: "c1", name: "Nia", nanunaId: "n1" },
      { childId: "c2", name: "Luka", nanunaId: null },
    ];
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: "children_in_care", children }, 409));
    const out = await closeVisit({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "children_in_care", children });
  });

  it("ac3_children_in_care_with_empty_list_still_maps_to_blocker", async () => {
    // Defensive: a malformed 409 without a children array still routes to the blocker, not error.
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ error: "children_in_care" }, 409));
    const out = await closeVisit({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "children_in_care", children: [] });
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await closeVisit({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

// --- Mark-paid (closed → settled) — mother-own OR operator -------------------

describe("markVisitPaid", () => {
  it("ac2_mark_paid_records_desk_settlement_maps_200_settled_true", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visit: SETTLED_VISIT, totalGel: 4500, settled: true }, 200));
    const out = await markVisitPaid({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "settled", visit: SETTLED_VISIT, totalGel: 4500, settled: true });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/billing/visits/${VISIT_ID}/mark-paid`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });

  it("ac5_remark_on_settled_visit_is_idempotent_noop_settled_false", async () => {
    // Re-marking a settled visit ⇒ settled:false, no second event, never an error (EDGE-6).
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ visit: SETTLED_VISIT, totalGel: 4500, settled: false }, 200));
    const out = await markVisitPaid({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("settled");
    expect((out as Extract<MarkPaidOutcome, { status: "settled" }>).settled).toBe(false);
  });

  it("edge7_mark_paid_on_open_visit_maps_to_visit_not_closed", async () => {
    // Cannot settle an unclosed visit — close it first (EDGE-7).
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: "visit_not_closed", currentStatus: "open" }, 409));
    const out = await markVisitPaid({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "visit_not_closed" });
  });

  it("maps a transport fault to error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await markVisitPaid({ visitId: VISIT_ID }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});
