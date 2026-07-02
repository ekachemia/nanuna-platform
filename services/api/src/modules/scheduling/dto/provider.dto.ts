import { z } from 'zod';
import { ServiceCategory } from './service.dto.js';

/**
 * Typed contract for us_providers_rooms — PROVIDERS (see
 * stories/us_providers_rooms/tech.md §Typed Contract Slot).
 *
 * A provider has a non-empty `name` + a `category` drawn from the SHARED
 * service_category vocabulary (D-2) — reused verbatim from service.dto so a future
 * provider↔service category filter (Q-1) is trivially type-aligned. `category` is
 * descriptive metadata in v1 (no enforcement, OOS-2).
 *
 * Duplicate display names are ALLOWED (EDGE-3) — resources are id-distinct; there
 * is no unique constraint. Only reception_admin/admin may create / edit /
 * (de)activate a provider (§3); enforced by the controller RolesGuard, backed by
 * RLS (migration 0008).
 */

export const PROVIDER_NAME_MAX = 200;

/** Providers reuse the treatment-category vocabulary with services (D-2). */
export const ProviderCategory = ServiceCategory;
export type ProviderCategory = z.infer<typeof ProviderCategory>;

// POST /v1/scheduling/providers ----------------------------------------------
// On any failure → 400 with field errors and NO providers row (EDGE-2/EDGE-4).
export const CreateProviderRequest = z.object({
  name: z.string().trim().min(1).max(PROVIDER_NAME_MAX), // EDGE-4 (blank rejected)
  category: ProviderCategory, // EDGE-2 (invalid rejected); metadata only in v1
});
export type CreateProviderRequest = z.infer<typeof CreateProviderRequest>;

// PATCH /v1/scheduling/providers/:id — every field optional, at least one required.
export const UpdateProviderRequest = CreateProviderRequest.partial().refine(
  (o) => Object.keys(o).length > 0,
  { message: 'at least one field required' },
);
export type UpdateProviderRequest = z.infer<typeof UpdateProviderRequest>;

/** Canonical read model (200/201). */
export interface Provider {
  id: string;
  name: string;
  category: ProviderCategory;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /v1/scheduling/providers?status=active|inactive|all (default active). */
export interface ListProvidersResponse {
  providers: Provider[];
}

/** The mutable (diffable) fields of a provider, for an edit audit (AC-3). */
export type EditableProviderFields = {
  name: string;
  category: ProviderCategory;
};

export interface ProviderUpdateDiff {
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/**
 * Field-level diff for a `provider.updated` audit entry (§M+2). Only the fields
 * that ACTUALLY changed appear in before/after — provider rows are non-sensitive
 * reference data so values are recorded verbatim (no redaction). An empty
 * `changedFields` means a true no-op: the service skips the update entirely (no
 * row write, no audit).
 */
export function diffProviderForAudit(
  before: EditableProviderFields,
  after: EditableProviderFields,
): ProviderUpdateDiff {
  const fields: (keyof EditableProviderFields)[] = ['name', 'category'];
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
