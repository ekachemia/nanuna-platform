import { z } from 'zod';

/**
 * Typed contract for us_service_catalog (see
 * stories/us_service_catalog/tech.md §Typed Contract Slot).
 *
 * Money note (§M+1): price_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive
 * — the architecture-wide money model (billing.md, us_cafe_retail_catalog D-4).
 * The tech.md slot predates that standardization and wrote a 2-dp number; this
 * implementation aligns the catalog with the locked tetri model so a service price
 * composes cleanly with line_items.amount_gel / visits.total_gel downstream.
 *
 * Only reception_admin/admin may create / edit / (de)activate a service (§3);
 * enforced by the controller RolesGuard, backed by RLS (migration 0007).
 */

export const NAME_MAX = 200;

export const ServiceCategory = z.enum(['hair', 'nail', 'facial', 'wellness']);
export type ServiceCategory = z.infer<typeof ServiceCategory>;

// POST /v1/scheduling/services ------------------------------------------------
// On any failure → 400 with field errors and NO services row (EDGE-1/EDGE-2).
export const CreateServiceRequest = z.object({
  name: z.string().trim().min(1).max(NAME_MAX),
  category: ServiceCategory,
  defaultDurationMin: z.number().int().positive(), // hint only (§5)
  priceGel: z.number().int().positive(), // integer minor units (tetri); VAT-inclusive (§M+1)
});
export type CreateServiceRequest = z.infer<typeof CreateServiceRequest>;

// PATCH /v1/scheduling/services/:id — every field optional, at least one required.
export const UpdateServiceRequest = CreateServiceRequest.partial().refine(
  (o) => Object.keys(o).length > 0,
  { message: 'at least one field required' },
);
export type UpdateServiceRequest = z.infer<typeof UpdateServiceRequest>;

/** Canonical read model (200/201). priceGel is tetri (integer minor units). */
export interface Service {
  id: string;
  name: string;
  category: ServiceCategory;
  defaultDurationMin: number; // hint only (§5)
  priceGel: number; // tetri, VAT-inclusive (§M+1)
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /v1/scheduling/services?status=active|inactive|all (default active). */
export interface ListServicesResponse {
  services: Service[];
}

export const ListStatus = z.enum(['active', 'inactive', 'all']).default('active');
export type ListStatus = z.infer<typeof ListStatus>;

/** The mutable (diffable) fields of a service, for an edit audit (AC-2). */
export type EditableServiceFields = {
  name: string;
  category: ServiceCategory;
  defaultDurationMin: number;
  priceGel: number;
};

export interface ServiceUpdateDiff {
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/**
 * Field-level diff for a `service.updated` audit entry (§M+2). Only the fields
 * that ACTUALLY changed appear in before/after — catalog data is non-sensitive so
 * values are recorded verbatim (no redaction needed). An empty `changedFields`
 * means a true no-op: the service skips the update entirely (no row write, no
 * audit).
 */
export function diffServiceForAudit(
  before: EditableServiceFields,
  after: EditableServiceFields,
): ServiceUpdateDiff {
  const fields: (keyof EditableServiceFields)[] = [
    'name',
    'category',
    'defaultDurationMin',
    'priceGel',
  ];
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
