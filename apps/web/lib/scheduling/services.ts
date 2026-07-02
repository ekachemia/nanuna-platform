/**
 * FE binding for the service catalog (us_service_catalog) against the MERGED
 * backend scheduling surface (services/api/.../scheduling.controller.ts):
 *   GET    /v1/scheduling/services?status=active|inactive|all  -> ListServicesResponse  (RolesGuard)
 *   POST   /v1/scheduling/services                             -> Service (201)         (RolesGuard)
 *   PATCH  /v1/scheduling/services/:id                         -> Service (200)         (RolesGuard)
 *   DELETE /v1/scheduling/services/:id                         -> Service (200, soft)   (RolesGuard)
 *   POST   /v1/scheduling/services/:id/activate                -> Service (200)         (RolesGuard)
 *
 * All routes are reception_admin/admin only — reads/writes route through authzFetch
 * so a non-operator (403) is redirected to /403 and catalog data is NEVER painted
 * (the backend RolesGuard + RLS are the authoritative enforcement, tech.md D-3).
 *
 * MONEY (§M+1): the backend `priceGel` field is INTEGER MINOR UNITS (tetri),
 * VAT-inclusive — see service.dto.ts. The operator enters/reads a GEL amount; this
 * module is the single conversion seam: GEL→tetri on the way out (×100, rounded to
 * a whole tetri), tetri→GEL on the way in (÷100), and a ₾-prefixed display string.
 *
 * Pure, dependency-light helpers so the contract mapping + form validation + money
 * conversion are unit-testable without a browser (vitest env is node). UI lives in
 * the /console/catalog/services route components, which drive these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror service.dto.ts verbatim) -------------------------

/** Service category enum — invalid values rejected by Zod + DB enum (EDGE-1). */
export const SERVICE_CATEGORIES = ["hair", "nail", "facial", "wellness"] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

/** Canonical read model (mirrors backend `Service`). `priceGel` is tetri. */
export interface Service {
  id: string;
  name: string;
  category: ServiceCategory;
  defaultDurationMin: number; // hint only (§5)
  priceGel: number; // tetri (integer minor units), VAT-inclusive (§M+1)
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ListStatus = "active" | "inactive" | "all";

/** Max name length mirrors the backend Zod schema (NAME_MAX). */
export const NAME_MAX = 200;

// --- Money: the single GEL <-> tetri conversion seam -------------------------

/**
 * Convert a GEL amount (what the operator types) to whole tetri (what the backend
 * stores). 12.5 GEL -> 1250 tetri. Rounds to the nearest whole tetri to avoid
 * float dust (e.g. 0.1 * 100 = 10.000000000000002). Returns NaN for a non-finite
 * input so callers treat it as invalid.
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
 * Parse a free-text GEL price input to tetri. Accepts a decimal GEL string with up
 * to 2 fraction digits (e.g. "12", "12.5", "12.50"); a comma decimal separator is
 * normalized to a dot (Georgian locale). Returns null when the input is not a valid
 * positive money amount (EDGE-2: zero / negative / non-numeric / >2dp all rejected).
 */
export function parseGelToTetri(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".");
  if (trimmed.length === 0) return null;
  // Up to 2 decimal places; no sign, no exponent, no thousands separators.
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
 * List outcome. `ok` carries the service array; `error` is an FE-only transport
 * fault. A 401/403 never reaches here — authzFetch redirects (and throws
 * AuthzRedirect) before this resolves, so a denial is never painted.
 */
export type ListServicesOutcome = { status: "ok"; services: Service[] } | { status: "error" };

export async function listServices(
  input: { status: ListStatus },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ListServicesOutcome> {
  const url = `${deps.apiBase}/v1/scheduling/services?status=${encodeURIComponent(input.status)}`;
  const res = await authzFetch(url, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { services?: unknown };
    if (Array.isArray(body.services))
      return { status: "ok", services: body.services as Service[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Create / Edit validation ------------------------------------------------

/** i18n keys for client-side service-form validation (shared by create + edit). */
export interface ServiceFieldErrors {
  name?: "catalog.form.error.nameRequired";
  category?: "catalog.form.error.categoryRequired";
  defaultDurationMin?: "catalog.form.error.durationInvalid";
  priceGel?: "catalog.form.error.priceInvalid";
}

/** Raw (string) form values, as held in component state. */
export interface ServiceFormValues {
  name: string;
  category: ServiceCategory | "";
  defaultDurationMin: string;
  priceGel: string; // GEL, free text
}

/** A validated, backend-shaped service payload (priceGel is tetri). */
export interface ServicePayload {
  name: string;
  category: ServiceCategory;
  defaultDurationMin: number;
  priceGel: number; // tetri
}

/**
 * Validate the service form (create or edit). Returns field errors keyed for i18n;
 * an empty object means the values are submittable. Mirrors the backend Zod schema
 * (name non-empty ≤200, category in enum, duration positive int, priceGel > 0).
 */
export function validateServiceForm(values: ServiceFormValues): ServiceFieldErrors {
  const errors: ServiceFieldErrors = {};

  const name = values.name.trim();
  if (name.length === 0 || name.length > NAME_MAX) errors.name = "catalog.form.error.nameRequired";

  // EDGE-1: category must be one of the enum values (the <select> offers only these).
  if (!SERVICE_CATEGORIES.includes(values.category as ServiceCategory))
    errors.category = "catalog.form.error.categoryRequired";

  const duration = Number(values.defaultDurationMin.trim());
  if (
    values.defaultDurationMin.trim().length === 0 ||
    !Number.isInteger(duration) ||
    duration <= 0
  )
    errors.defaultDurationMin = "catalog.form.error.durationInvalid";

  // EDGE-2: zero / negative / non-numeric / >2dp price rejected.
  if (parseGelToTetri(values.priceGel) === null) errors.priceGel = "catalog.form.error.priceInvalid";

  return errors;
}

/**
 * Build the backend payload from validated form values. Throws if called on invalid
 * values (callers validate first) — keeps the conversion seam total. The GEL price
 * is converted to tetri here, the single outbound money conversion point.
 */
export function toServicePayload(values: ServiceFormValues): ServicePayload {
  const priceGel = parseGelToTetri(values.priceGel);
  const duration = Number(values.defaultDurationMin.trim());
  if (priceGel === null || !SERVICE_CATEGORIES.includes(values.category as ServiceCategory))
    throw new Error("toServicePayload called on invalid values");
  return {
    name: values.name.trim(),
    category: values.category as ServiceCategory,
    defaultDurationMin: duration,
    priceGel,
  };
}

// --- Create ------------------------------------------------------------------

/**
 * Create outcome. `created` (AC-1) carries the new service; `validation_error`
 * mirrors a backend 400 (EDGE-1/EDGE-2 if the client guard is bypassed); `error`
 * is an FE-only transport fault. A non-operator attempt is redirected by authzFetch
 * and never resolves to a status here.
 */
export type CreateServiceOutcome =
  | { status: "created"; service: Service }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitCreateService(
  payload: ServicePayload,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CreateServiceOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/services`,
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
    const service = (await res.json()) as Service;
    if (service && typeof service.id === "string") return { status: "created", service };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Edit --------------------------------------------------------------------

/**
 * Edit outcome. `updated` (AC-2), `not_found` (deleted under the operator), and
 * `validation_error` mirror the backend; `error` is an FE-only transport fault.
 */
export type UpdateServiceOutcome =
  | { status: "updated"; service: Service }
  | { status: "not_found" }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitUpdateService(
  input: { id: string; payload: ServicePayload },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<UpdateServiceOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/services/${encodeURIComponent(input.id)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input.payload),
    },
    deps.authz,
  );
  if (res.status === 404) return { status: "not_found" };
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  try {
    const service = (await res.json()) as Service;
    if (service && typeof service.id === "string") return { status: "updated", service };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Deactivate / Reactivate -------------------------------------------------

/**
 * Activation-toggle outcome (shared by deactivate AC-3 and reactivate AC-5).
 * `ok` carries the updated service (with its flipped `active`); `not_found` is a
 * 404; `error` is an FE-only transport fault.
 */
export type ToggleActiveOutcome =
  | { status: "ok"; service: Service }
  | { status: "not_found" }
  | { status: "error" };

/** AC-3: DELETE soft-deactivates (active = false); never a hard delete (D-1). */
export async function submitDeactivateService(
  input: { id: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ToggleActiveOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/services/${encodeURIComponent(input.id)}`,
    { method: "DELETE" },
    deps.authz,
  );
  return toToggleOutcome(res);
}

/** AC-5: POST :id/activate reactivates (active = true). */
export async function submitReactivateService(
  input: { id: string },
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ToggleActiveOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/services/${encodeURIComponent(input.id)}/activate`,
    { method: "POST" },
    deps.authz,
  );
  return toToggleOutcome(res);
}

async function toToggleOutcome(res: Response): Promise<ToggleActiveOutcome> {
  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) return { status: "error" };
  try {
    const service = (await res.json()) as Service;
    if (service && typeof service.id === "string") return { status: "ok", service };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
