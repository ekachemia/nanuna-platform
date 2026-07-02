/**
 * FE binding for the café/retail catalog (us_cafe_retail_catalog) against the MERGED
 * backend billing surface (services/api/.../billing/catalog.controller.ts +
 * dto/catalog-item.dto.ts):
 *   GET   /v1/billing/catalog-items?active=true|false   -> { catalogItems: CatalogItemDto[] }
 *   GET   /v1/billing/catalog-items                      -> all (active + inactive)
 *   POST  /v1/billing/catalog-items                      -> CatalogItemDto (201)  (AC-1)
 *   PATCH /v1/billing/catalog-items/:id                  -> CatalogItemDto (200)  (AC-2/AC-3/EDGE-2)
 *
 * There is NO DELETE (D-2): removal is DEACTIVATION via PATCH { active: false } (AC-3,
 * EDGE-1) so historical line_items.source_ref stays valid; the same PATCH with
 * { active: true } reactivates the same row (EDGE-2). Price edits are non-retroactive —
 * posted line_items keep their snapshotted amount (enforced in us_post_charges, D-3);
 * this module never touches line items.
 *
 * ALL routes are reception_admin/admin only — reads/writes route through authzFetch so a
 * non-operator (403) is redirected to /403 and catalog data is NEVER painted (the backend
 * RolesGuard + RLS are the authoritative enforcement, tech.md AC-4); this is the UI gate.
 *
 * MONEY (§M+1): `priceGel` on the wire is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive.
 * The operator enters/reads a GEL amount; this module is the single conversion seam:
 * GEL→tetri on the way out (×100, rounded to whole tetri — no float drift), tetri→GEL on
 * the way in (÷100), and a ₾-prefixed display string — mirroring the visit-tab money seam.
 *
 * Pure, dependency-light helpers so the contract mapping + form validation + money
 * conversion are unit-testable without a browser (vitest env is node). UI lives in the
 * /console/catalog/cafe-retail route components, which drive these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror dto/catalog-item.dto.ts verbatim) ----------------

/** Item kind enum — invalid values rejected by Zod + DB enum (EDGE-4). */
export const CATALOG_ITEM_KINDS = ["cafe", "retail"] as const;
export type CatalogItemKind = (typeof CATALOG_ITEM_KINDS)[number];

/** Canonical read model (mirrors backend `CatalogItemDto`). `priceGel` is tetri. */
export interface CatalogItem {
  id: string;
  kind: CatalogItemKind;
  name: string;
  priceGel: number; // tetri (integer minor units), VAT-inclusive (§M+1)
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** List filter — FE UI vocabulary; mapped to the backend `?active=` query below. */
export type ListFilter = "active" | "inactive" | "all";

/** Max name length mirrors the backend Zod schema (NAME_MAX). */
export const NAME_MAX = 200;

// --- Money: the single GEL <-> tetri conversion seam -------------------------

/**
 * Convert a GEL amount (what the operator types) to whole tetri (what the backend
 * stores). 12.5 GEL -> 1250 tetri. Rounds to the nearest whole tetri to avoid float
 * dust (e.g. 0.1 * 100 = 10.000000000000002). Returns NaN for a non-finite input.
 */
export function gelToTetri(gel: number): number {
  if (!Number.isFinite(gel)) return NaN;
  return Math.round(gel * 100);
}

/** Convert whole tetri (backend) to a GEL number for display/editing. */
export function tetriToGel(tetri: number): number {
  return tetri / 100;
}

/**
 * Parse a free-text GEL price input to tetri. Accepts a decimal GEL string with up to
 * 2 fraction digits (e.g. "12", "12.5", "12.50"); a comma decimal separator is
 * normalized to a dot (Georgian locale). Returns null when the input is not a valid
 * positive money amount (EDGE-4: zero / negative / non-numeric / >2dp all rejected).
 */
export function parseGelToTetri(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".");
  if (trimmed.length === 0) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const gel = Number(trimmed);
  if (!Number.isFinite(gel) || gel <= 0) return null;
  return gelToTetri(gel);
}

/**
 * Format tetri as a GEL display string with the ₾ symbol and 2 decimal places.
 * 1250 -> "₾12.50". Display-only — never used as form input.
 */
export function formatGel(tetri: number): string {
  return `₾${tetriToGel(tetri).toFixed(2)}`;
}

// --- List --------------------------------------------------------------------

/**
 * List outcome. `ok` carries the item array; `error` is an FE-only transport fault.
 * A 401/403 never reaches here — authzFetch redirects (and throws AuthzRedirect)
 * before this resolves, so a denial is never painted (AC-4).
 */
export type ListCatalogItemsOutcome =
  | { status: "ok"; items: CatalogItem[] }
  | { status: "error" };

/** Map the FE filter to the backend `?active=` query. `all` omits the param. */
function filterToQuery(filter: ListFilter): string {
  if (filter === "active") return "?active=true";
  if (filter === "inactive") return "?active=false";
  return "";
}

export async function listCatalogItems(
  input: { filter: ListFilter },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ListCatalogItemsOutcome> {
  const url = `${deps.apiBase}/v1/billing/catalog-items${filterToQuery(input.filter)}`;
  const res = await authzFetch(url, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { catalogItems?: unknown };
    if (Array.isArray(body.catalogItems))
      return { status: "ok", items: body.catalogItems as CatalogItem[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Create / Edit validation ------------------------------------------------

/** i18n keys for client-side café-item-form validation (shared by create + edit). */
export interface CatalogItemFieldErrors {
  kind?: "cafeCatalog.form.error.kindRequired";
  name?: "cafeCatalog.form.error.nameRequired";
  priceGel?: "cafeCatalog.form.error.priceInvalid";
}

/** Raw (string) form values, as held in component state. */
export interface CatalogItemFormValues {
  kind: CatalogItemKind | "";
  name: string;
  priceGel: string; // GEL, free text
}

/** A validated, backend-shaped create payload (priceGel is tetri). */
export interface CatalogItemPayload {
  kind: CatalogItemKind;
  name: string;
  priceGel: number; // tetri
}

/**
 * Validate the café/retail item form (create or edit). Returns field errors keyed for
 * i18n; an empty object means the values are submittable. Mirrors the backend Zod
 * schema (kind in enum, name non-blank ≤200, priceGel > 0 as whole tetri).
 */
export function validateCatalogItemForm(values: CatalogItemFormValues): CatalogItemFieldErrors {
  const errors: CatalogItemFieldErrors = {};

  // EDGE-4: kind must be one of the enum values (the <select> offers only these).
  if (!CATALOG_ITEM_KINDS.includes(values.kind as CatalogItemKind))
    errors.kind = "cafeCatalog.form.error.kindRequired";

  const name = values.name.trim();
  if (name.length === 0 || name.length > NAME_MAX)
    errors.name = "cafeCatalog.form.error.nameRequired";

  // EDGE-4: zero / negative / non-numeric / >2dp price rejected.
  if (parseGelToTetri(values.priceGel) === null)
    errors.priceGel = "cafeCatalog.form.error.priceInvalid";

  return errors;
}

/**
 * Build the backend create payload from validated form values. Throws if called on
 * invalid values (callers validate first) — keeps the conversion seam total. The GEL
 * price is converted to tetri here, the single outbound money conversion point.
 */
export function toCatalogItemPayload(values: CatalogItemFormValues): CatalogItemPayload {
  const priceGel = parseGelToTetri(values.priceGel);
  if (priceGel === null || !CATALOG_ITEM_KINDS.includes(values.kind as CatalogItemKind))
    throw new Error("toCatalogItemPayload called on invalid values");
  return {
    kind: values.kind as CatalogItemKind,
    name: values.name.trim(),
    priceGel,
  };
}

// --- Create ------------------------------------------------------------------

/**
 * Create outcome. `created` (AC-1) carries the new item; `validation_error` mirrors a
 * backend 400 (EDGE-4 if the client guard is bypassed); `error` is an FE-only transport
 * fault. A non-operator attempt is redirected by authzFetch and never resolves here.
 */
export type CreateCatalogItemOutcome =
  | { status: "created"; item: CatalogItem }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitCreateCatalogItem(
  payload: CatalogItemPayload,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CreateCatalogItemOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/billing/catalog-items`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    deps.authz,
  );
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  try {
    const item = (await res.json()) as CatalogItem;
    if (item && typeof item.id === "string") return { status: "created", item };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Edit --------------------------------------------------------------------

/** Editable content fields for a PATCH (name + price only; activation is separate). */
export interface EditCatalogItemPayload {
  name: string;
  priceGel: number; // tetri
}

/**
 * Edit outcome. `updated` (AC-2), `not_found` (removed under the operator), and
 * `validation_error` mirror the backend; `error` is an FE-only transport fault.
 */
export type UpdateCatalogItemOutcome =
  | { status: "updated"; item: CatalogItem }
  | { status: "not_found" }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitUpdateCatalogItem(
  input: { id: string; payload: EditCatalogItemPayload },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<UpdateCatalogItemOutcome> {
  const res = await patchItem(input.id, { ...input.payload }, deps);
  if (res.status === 404) return { status: "not_found" };
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  return readItem(res, (item) => ({ status: "updated", item }));
}

// --- Deactivate / Reactivate (soft, via PATCH { active }) --------------------

/**
 * Activation-toggle outcome (shared by deactivate AC-3 and reactivate EDGE-2).
 * `ok` carries the updated item (with its flipped `active`); `not_found` is a 404;
 * `error` is an FE-only transport fault.
 */
export type ToggleActiveOutcome =
  | { status: "ok"; item: CatalogItem }
  | { status: "not_found" }
  | { status: "error" };

/** AC-3 / EDGE-1: soft-deactivate (active = false). Never a hard delete (D-2). */
export async function submitDeactivateCatalogItem(
  input: { id: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ToggleActiveOutcome> {
  return toToggleOutcome(await patchItem(input.id, { active: false }, deps));
}

/** EDGE-2: reactivate the same row (active = true), preserving its id + history. */
export async function submitReactivateCatalogItem(
  input: { id: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ToggleActiveOutcome> {
  return toToggleOutcome(await patchItem(input.id, { active: true }, deps));
}

// --- Shared PATCH plumbing ---------------------------------------------------

function patchItem(
  id: string,
  body: Record<string, unknown>,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<Response> {
  return authzFetch(
    `${deps.apiBase}/v1/billing/catalog-items/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    deps.authz,
  );
}

async function toToggleOutcome(res: Response): Promise<ToggleActiveOutcome> {
  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) return { status: "error" };
  return readItem(res, (item) => ({ status: "ok", item }));
}

async function readItem<T extends { status: string }>(
  res: Response,
  ok: (item: CatalogItem) => T,
): Promise<T | { status: "error" }> {
  try {
    const item = (await res.json()) as CatalogItem;
    if (item && typeof item.id === "string") return ok(item);
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
