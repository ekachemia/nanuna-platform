/**
 * FE binding for the RECEPTION (operator) desk variant of child-profile
 * management (us_reception_manage_child) against the merged backend reception
 * surface:
 *
 *   POST  /v1/profiles/reception/children          -> 201 ChildResponse
 *                                                  | 409 { status:'mother_not_found' }
 *                                                  | 403 { status:'forbidden' }
 *                                                  | 400 field errors
 *   PATCH /v1/profiles/reception/children/:id      -> 200 ChildResponse | 404 | 400
 *   POST  /v1/profiles/reception/children/:id/archive
 *                                                  -> 200 ArchiveChildResponse | 404
 *
 * The operator manages a child ON A CONFIRMED MOTHER'S BEHALF (§3 operator
 * privilege, D-3). The ONLY differences from self-service are authorization and
 * attribution; the field rules, validation, sensitivity handling and soft-delete
 * are reused verbatim from ./children (AC-3, D-2) — this module never re-invents
 * a field rule.
 *
 * Reuse map:
 *  - validateAddChild / AddChildFormValues / FIELD_ORDER  — form validation (AC-3)
 *  - buildCreateBody                                       — create body (AC-1) + motherId
 *  - buildUpdateBody / isNoChange / childToFormValues      — edit body (AC-2)
 *  - ChildResponse / ArchiveChildResponse                  — contract shapes
 *
 * SECURITY / attribution:
 *  - The create body carries an explicit, CONFIRMED `motherId` (EDGE-1/D-4); the
 *    created CHILDREN.mother_id is that target, never the operator's (AC-1).
 *  - There is NO `actorId` field in any request body — the audit actor is always
 *    the authenticated operator server-side (auth.uid(), D-1, EDGE-4, §M+2).
 *  - Sensitive child health data (allergies / medical_notes / photo) is never put
 *    in a URL, page title, toast, or log; only a Storage object PATH is ever sent.
 *  - All reception calls route through authzFetch, so a non-operator 403 redirects
 *    to /403 and NEVER paints another mother's data (AC-4, EDGE-5 UI gate; the
 *    backend RolesGuard remains the real enforcement).
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import {
  buildCreateBody,
  parseChildResponse,
  type AddChildFormValues,
  type ArchiveChildResponse,
  type ChildResponse,
} from "./children";

export { apiBase, type IdentityClientDeps };
export type { AddChildFormValues, ChildResponse, ArchiveChildResponse };

/** Base path for the reception (operator-on-behalf) surface. */
const RECEPTION_BASE = "/v1/profiles/reception/children";

// --- Target-mother selection (EDGE-1 / EDGE-2 / D-4) -------------------------

/** UUID v-agnostic shape; the backend `z.string().uuid()` is authoritative. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** i18n key for the mother-select field error. Empty ⇒ ok to confirm. */
export type MotherSelectError =
  | "reception.mother.error.required"
  | "reception.mother.error.invalid";

/**
 * Validate the operator's confirmed target-mother id before any write (EDGE-1).
 * Blank ⇒ required; a non-uuid ⇒ invalid (the backend resolves role='mother'
 * and returns mother_not_found, EDGE-2, only once the shape is valid). Returns
 * null when the id is acceptable to confirm.
 */
export function validateMotherId(motherId: string): MotherSelectError | null {
  const v = motherId.trim();
  if (v.length === 0) return "reception.mother.error.required";
  if (!UUID_RE.test(v)) return "reception.mother.error.invalid";
  return null;
}

// --- Create on behalf (AC-1 / EDGE-1 / EDGE-2) ------------------------------

/**
 * Build the create-on-behalf request body: the self-service create body
 * (name + DOB + optional care/sensitive fields + optional photo PATH) PLUS the
 * CONFIRMED target `motherId` (AC-1, D-4). The operator's own id is never used.
 */
export function buildCreateOnBehalfBody(
  motherId: string,
  values: AddChildFormValues,
  photoPath: string | null,
): Record<string, string> {
  return { ...buildCreateBody(values, photoPath), motherId: motherId.trim() };
}

/**
 * Create outcome. `created` carries the new child owned by the target mother
 * (AC-1); `mother_not_found` is the 409 when the confirmed motherId has no
 * role='mother' account (EDGE-2 — the account must be created via identity
 * first, OOS-3); `validation_error` carries server-keyed field errors (AC-3
 * fallback); `error` is an FE-only transport fault. A non-operator 403 is
 * redirected by authzFetch and never resolves to a status here (AC-4).
 */
export type CreateOnBehalfOutcome =
  | { status: "created"; child: ChildResponse }
  | { status: "mother_not_found" }
  | { status: "validation_error"; errors: Record<string, string> }
  | { status: "error" };

/** Normalize the backend 400 field-error shapes into a flat field -> message map. */
function parseFieldErrors(body: unknown): Record<string, string> | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (b.status === "invalid_request" && Array.isArray(b.fields)) {
    const out: Record<string, string> = {};
    for (const f of b.fields as { path?: unknown; message?: unknown }[]) {
      if (typeof f.path === "string") out[f.path] = String(f.message ?? "");
    }
    return out;
  }
  if (b.status === "validation_error" && b.errors && typeof b.errors === "object") {
    return b.errors as Record<string, string>;
  }
  return null;
}

export async function submitCreateOnBehalf(
  body: Record<string, string>,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CreateOnBehalfOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}${RECEPTION_BASE}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    deps.authz,
  );

  if (res.status === 201) {
    const child = parseChildResponse(await safeJson(res));
    return child ? { status: "created", child } : { status: "error" };
  }

  if (res.status === 409) {
    const b = (await safeJson(res)) as { status?: unknown } | null;
    if (b && b.status === "mother_not_found") return { status: "mother_not_found" };
    return { status: "error" };
  }

  if (res.status === 400) {
    const errors = parseFieldErrors(await safeJson(res));
    return { status: "validation_error", errors: errors ?? {} };
  }

  return { status: "error" };
}

// --- Edit on behalf (AC-2 / EDGE-3 / EDGE-4) --------------------------------

/**
 * Edit outcome. `updated` carries the refreshed child (AC-2); `validation_error`
 * carries server-keyed field errors; `not_found` is a 404 (the child id is not a
 * managed child — EDGE-1, no disclosure); `error` is an FE-only transport fault.
 * A non-operator 403 is redirected by authzFetch (AC-4).
 */
export type UpdateOnBehalfOutcome =
  | { status: "updated"; child: ChildResponse }
  | { status: "validation_error"; errors: Record<string, string> }
  | { status: "not_found" }
  | { status: "error" };

export async function submitUpdateOnBehalf(
  childId: string,
  body: Record<string, string | null>,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<UpdateOnBehalfOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}${RECEPTION_BASE}/${encodeURIComponent(childId)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    deps.authz,
  );

  if (res.status === 200) {
    const child = parseChildResponse(await safeJson(res));
    return child ? { status: "updated", child } : { status: "error" };
  }
  if (res.status === 404) return { status: "not_found" };
  if (res.status === 400) {
    const errors = parseFieldErrors(await safeJson(res));
    return { status: "validation_error", errors: errors ?? {} };
  }
  return { status: "error" };
}

// --- Archive on behalf (AC-5 / EDGE-2) --------------------------------------

/**
 * Archive outcome. The three backend body statuses are surfaced verbatim so the
 * UI routes each to its own state: `archived` (success, AC-5), `child_in_care`
 * (blocked — release first, AC-5; a 200 BODY status, not an HTTP error),
 * `already_archived` (idempotent neutral, EDGE-2). `not_found` is a 404 (not a
 * managed child, EDGE-1). `error` is a transport fault. A non-operator 403 is
 * redirected by authzFetch (AC-4).
 */
export type ArchiveOnBehalfOutcome =
  | { status: "archived"; response: ArchiveChildResponse }
  | { status: "already_archived"; response: ArchiveChildResponse }
  | { status: "child_in_care"; response: ArchiveChildResponse }
  | { status: "not_found" }
  | { status: "error" };

export async function submitArchiveOnBehalf(
  childId: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ArchiveOnBehalfOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}${RECEPTION_BASE}/${encodeURIComponent(childId)}/archive`,
    { method: "POST" },
    deps.authz,
  );

  if (res.status === 404) return { status: "not_found" };
  if (res.status !== 200) return { status: "error" };

  const body = (await safeJson(res)) as ArchiveChildResponse | null;
  if (
    body &&
    (body.status === "archived" ||
      body.status === "already_archived" ||
      body.status === "child_in_care")
  ) {
    return { status: body.status, response: body };
  }
  return { status: "error" };
}

/** Parse JSON without throwing on an empty/non-JSON body. */
async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}
