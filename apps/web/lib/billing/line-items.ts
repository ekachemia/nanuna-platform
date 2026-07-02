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
  createdAt: string; // ISO timestamp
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

/** Read the backend's `{ status }` discriminator without throwing on a non-JSON body. */
async function readStatus(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { status?: unknown };
    return typeof body.status === "string" ? body.status : null;
  } catch {
    return null;
  }
}
