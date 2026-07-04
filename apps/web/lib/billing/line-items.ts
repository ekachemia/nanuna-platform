/**
 * FE binding for LINE_ITEMS (us_post_charges) against the MERGED backend billing
 * surface (services/api/.../billing/line-items.controller.ts + dto/line-item.dto.ts):
 *
 *   GET  /v1/billing/visits/:id/line-items  -> LineItemDto[]                 (the tab)
 *   POST /v1/billing/visits/:id/line-items  { catalogItemId, quantity }
 *        -> 201 LineItemDto                        (AC-1: charge posted)
 *        -> 409 { status:'visit_not_open' }        (EDGE-3: lost the race to close)
 *        -> 409 { status:'item_unavailable' }      (EDGE-4: deactivated SKU)
 *        -> 404 { status:'item_unavailable' }      (EDGE-4: item gone from catalog)
 *        -> 404 { status:'visit_not_found' }        (no tab to attach to)
 *        -> 403 { status:'forbidden' }             (AC-4: non-operator — authzFetch → /403)
 *
 * The single attach point where all four LINE_ITEMS.type values land on the one open
 * VISIT (§1, §9). Reception posts only café/retail through this HTTP surface; service
 * (booking.done) and childcare (custody.released) line items arrive via the backend
 * event seam and simply appear in the GET list — no operator UI (D-2). All four types
 * render in the one tab, distinguished by the type badge.
 *
 * The PRICE is never sent from the client: the body carries only the catalog item +
 * quantity; the backend SNAPSHOTS amount_gel = price_gel × quantity at post (D-3), so
 * a later catalog edit can never re-price a posted tab. Reception café/retail posts are
 * explicit operator actions and may legitimately repeat (two coffees) — the FE never
 * de-dupes a reception post (EDGE-2 applies only to event-driven charges, server-side).
 *
 * Operator reads/writes route through authzFetch, so a non-operator (403) is redirected
 * to /403 and NO tab data is ever painted — the backend RolesGuard + RLS are the
 * authoritative enforcement (tech.md threat model); this is the UI gate.
 *
 * MONEY (§M+1): `amountGel` on the wire is INTEGER MINOR UNITS (tetri), GEL,
 * VAT-inclusive. The tetri→GEL display seam is reused from ./visits (the single
 * read-side money seam) so no component formats money by hand.
 *
 * Pure, dependency-light helpers so the contract mapping is unit-testable without a
 * browser (vitest env is node). UI lives in the /console/visits/:id route components.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import { formatGel, tetriToGel } from "./visits";

export { apiBase, formatGel, tetriToGel, type IdentityClientDeps };

// --- Contract types (mirror dto/line-item.dto.ts verbatim) -------------------

/** Line-item type enum — all four accrue to the one open visit (§1, D-1). */
export const LINE_ITEM_TYPES = ["service", "childcare", "cafe", "retail"] as const;
export type LineItemType = (typeof LINE_ITEM_TYPES)[number];

/** Canonical read model for a line item. `amountGel` is tetri (integer minor units). */
export interface LineItemDto {
  id: string; // uuid
  visitId: string; // uuid → visits(id)
  type: LineItemType;
  sourceRef: string | null; // catalog_item_id | booking_id | custody_id
  description: string;
  quantity: number;
  amountGel: number; // tetri, VAT-inclusive — SNAPSHOTTED at post (D-3)
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null; // set on void (us_void_line_item, D-2); null while live
  createdAt: string; // ISO timestamp
}

/**
 * POST /v1/billing/line-items/:id/void response (mirrors dto/line-item.dto.ts).
 * `voided` is true on a real void, false on the idempotent no-op (already voided —
 * original metadata preserved) (AC-5, EDGE-4). `lineItem` is the voided row either way.
 */
export interface VoidLineItemResponse {
  lineItem: LineItemDto;
  voided: boolean;
}

// --- List the line items on a visit (the tab) -------------------------------

/**
 * List outcome. `ok` carries the item array; `error` is an FE-only transport fault.
 * A 401/403 never reaches here — authzFetch redirects (and throws AuthzRedirect)
 * before this resolves, so a denial is never painted (AC-4).
 */
export type ListLineItemsOutcome =
  | { status: "ok"; items: LineItemDto[] }
  | { status: "error" };

export async function listLineItems(
  input: { visitId: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ListLineItemsOutcome> {
  const url = `${deps.apiBase}/v1/billing/visits/${encodeURIComponent(input.visitId)}/line-items`;
  const res = await authzFetch(url, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as unknown;
    if (Array.isArray(body)) return { status: "ok", items: body as LineItemDto[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Post a café/retail charge (AC-1, EDGE-2/3/4) ---------------------------

/**
 * Post outcome — distinct statuses so the picker surfaces the right notice:
 *  - `posted`          (AC-1) — the new line item; append it to the tab + confirm.
 *  - `visit_not_open`  (EDGE-3) — the visit closed under the operator; the picker closes
 *                        back to the finalized tab; post-close corrections are refunds.
 *  - `item_unavailable`(EDGE-4) — the SKU was deactivated / removed; refresh the picker.
 *  - `error`           — an FE-only transport fault. A 401/403 never reaches here —
 *                        authzFetch redirects before this resolves (AC-4).
 */
export type PostChargeOutcome =
  | { status: "posted"; lineItem: LineItemDto }
  | { status: "visit_not_open" }
  | { status: "item_unavailable" }
  | { status: "error" };

export async function postCharge(
  input: { visitId: string; catalogItemId: string; quantity: number },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<PostChargeOutcome> {
  const url = `${deps.apiBase}/v1/billing/visits/${encodeURIComponent(input.visitId)}/line-items`;
  const res = await authzFetch(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Only the catalog item + quantity — never a price (snapshotted server-side, D-3).
      body: JSON.stringify({ catalogItemId: input.catalogItemId, quantity: input.quantity }),
    },
    deps.authz,
  );

  if (res.status === 409 || res.status === 404) {
    // Disambiguate the backend's typed status body (line-items.service.ts):
    //   409/404 item_unavailable  → EDGE-4; 409 visit_not_open / 404 visit_not_found → EDGE-3.
    const status = await readStatus(res);
    if (status === "item_unavailable") return { status: "item_unavailable" };
    // visit_not_open (409) and visit_not_found (404) both mean: no open tab to attach to.
    return { status: "visit_not_open" };
  }
  if (!res.ok) return { status: "error" };

  try {
    const lineItem = (await res.json()) as Partial<LineItemDto>;
    if (lineItem && typeof lineItem.id === "string") {
      return { status: "posted", lineItem: lineItem as LineItemDto };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Void a line item pre-settlement (us_void_line_item, AC-1/AC-3/AC-5, EDGE-1/3/4) ---

/**
 * FE binding to the MERGED backend void surface
 * (services/api/.../billing/void-line-item.controller.ts):
 *
 *   POST /v1/billing/line-items/:id/void  { reason }
 *        -> 200 { lineItem, voided }         (AC-1 real void; AC-5 no-op = voided:false)
 *        -> 409 { status:'visit_settled' }   (AC-3/EDGE-1 post-settlement → refund, us_refund)
 *        -> 404 { status:'line_item_not_found' | 'visit_not_found' }
 *        -> 403 { status:'forbidden' }       (AC-5 non-operator — authzFetch → /403, never reaches here)
 *
 * The void is keyed on the LINE-ITEM id (not the visit id) — a different base path from the
 * post/list surface. The body carries ONLY the required reason; the actor (voided_by) is the
 * session operator, never client input (§3). The reason is trimmed here to mirror the backend
 * Zod `.trim().min(1)`; the backend re-validates and is authoritative (AC-2/EDGE-3).
 *
 * Idempotency (AC-5, EDGE-4): re-voiding an already-voided item returns `voided:false` with the
 * original voided row — a clean no-op, never an error. The FE surfaces the (already) voided state.
 */
export type VoidChargeOutcome =
  | { status: "voided"; lineItem: LineItemDto; voided: boolean }
  | { status: "visit_settled" }
  | { status: "error" };

export async function voidLineItem(
  input: { lineItemId: string; reason: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<VoidChargeOutcome> {
  const url = `${deps.apiBase}/v1/billing/line-items/${encodeURIComponent(input.lineItemId)}/void`;
  const res = await authzFetch(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Only the reason travels — the actor (voided_by) is server-derived (§3).
      body: JSON.stringify({ reason: input.reason.trim() }),
    },
    deps.authz,
  );

  if (res.status === 409) {
    // The only 409 the void surface returns is visit_settled (pre-settlement gate, AC-3/EDGE-1).
    const status = await readStatus(res);
    if (status === "visit_settled") return { status: "visit_settled" };
    return { status: "error" };
  }
  if (!res.ok) return { status: "error" };

  try {
    const body = (await res.json()) as Partial<VoidLineItemResponse>;
    if (body && body.lineItem && typeof body.lineItem.id === "string") {
      return { status: "voided", lineItem: body.lineItem as LineItemDto, voided: Boolean(body.voided) };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Read the backend's `{ status }` discriminator without throwing on a non-JSON body. */
async function readStatus(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { status?: unknown };
    return typeof body.status === "string" ? body.status : null;
  } catch {
    return null;
  }
}
