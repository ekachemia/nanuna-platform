import { z } from 'zod';

/**
 * Typed contract for us_cafe_retail_catalog (see
 * stories/us_cafe_retail_catalog/tech.md §Typed Contract Slot).
 *
 * Money note (§M+1, D-4): priceGel is INTEGER MINOR UNITS (tetri), GEL,
 * VAT-inclusive — the architecture-wide money model, consistent with
 * services.price_gel / line_items.amount_gel / visits.total_gel.
 *
 * Only reception_admin/admin may create / edit / (de)activate a catalog item
 * (§3, AC-4); enforced by the controller RolesGuard, backed by RLS (migration
 * 0012). Removal is DEACTIVATION (active = false), never a hard delete (D-2).
 */

export const NAME_MAX = 200;

export const CatalogItemKind = z.enum(['cafe', 'retail']);
export type CatalogItemKind = z.infer<typeof CatalogItemKind>;

// POST /v1/billing/catalog-items ---------------------------------------------
// On any failure → 400 with field errors and NO catalog_items row (EDGE-4).
export const CreateCatalogItemRequest = z.object({
  kind: CatalogItemKind,
  name: z.string().trim().min(1).max(NAME_MAX),
  priceGel: z.number().int().positive(), // integer minor units (tetri); VAT-inclusive (§M+1)
});
export type CreateCatalogItemRequest = z.infer<typeof CreateCatalogItemRequest>;

// PATCH /v1/billing/catalog-items/:id — any subset, at least one field required.
export const UpdateCatalogItemRequest = z
  .object({
    name: z.string().trim().min(1).max(NAME_MAX).optional(),
    priceGel: z.number().int().positive().optional(),
    active: z.boolean().optional(),
  })
  .refine((o) => Object.keys(o).length > 0, { message: 'at least one field required' });
export type UpdateCatalogItemRequest = z.infer<typeof UpdateCatalogItemRequest>;

/** Canonical read model (200/201). priceGel is tetri (integer minor units). */
export interface CatalogItemDto {
  id: string;
  kind: CatalogItemKind;
  name: string;
  priceGel: number; // tetri, VAT-inclusive (§M+1)
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /v1/billing/catalog-items?active=true|false (omit = all). */
export interface ListCatalogItemsResponse {
  catalogItems: CatalogItemDto[];
}

// omit = all; true = active only (the us_post_charges picker source); false = inactive only.
export const ListCatalogItemsQuery = z.object({
  active: z.coerce.boolean().optional(),
});
export type ListCatalogItemsQuery = z.infer<typeof ListCatalogItemsQuery>;

/** The mutable (diffable) content fields of a catalog item, for an edit audit (AC-2). */
export type EditableCatalogItemFields = {
  name: string;
  priceGel: number;
};

export interface CatalogItemUpdateDiff {
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/**
 * Field-level diff for a `catalog_item.updated` audit entry (§M+2). Only the
 * fields that ACTUALLY changed appear in before/after — catalog data is
 * non-sensitive so values are recorded verbatim (no redaction). An empty
 * `changedFields` means a true no-op: the service skips the update entirely (no
 * row write, no audit). The `active` flag is NOT diffed here — activation is a
 * distinct status mutation audited as catalog_item.deactivated/.reactivated.
 */
export function diffCatalogItemForAudit(
  before: EditableCatalogItemFields,
  after: EditableCatalogItemFields,
): CatalogItemUpdateDiff {
  const fields: (keyof EditableCatalogItemFields)[] = ['name', 'priceGel'];
  const changedFields: string[] = [];
  const beforeOut: Record<string, unknown> = {};
  const afterOut: Record<string, unknown> = {};
  for (const f of fields) {
    if (before[f] !== after[f]) {
      changedFields.push(f);
      beforeOut[f] = before[f];
      afterOut[f] = after[f];
    }
  }
  return { changedFields, before: beforeOut, after: afterOut };
}
