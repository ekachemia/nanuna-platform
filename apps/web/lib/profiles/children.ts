/**
 * FE binding for child profiles (us_create_child_profile) against the merged
 * backend profiles surface:
 *   GET  /v1/profiles/children   -> { children: ChildResponse[] }  (role:mother)
 *   POST /v1/profiles/children   -> ChildResponse (201) | 400 field errors
 *
 * Pure, dependency-light helpers so the contract mapping + form validation are
 * unit-testable without a browser (vitest env is node). UI lives in the
 * /app/children route components, which drive these.
 *
 * Contract shapes mirror the backend DTOs verbatim
 * (services/api/src/modules/profiles/dto/child.dto.ts) so the FE never invents a
 * field or status the server can't emit. mother_id is NEVER sent — the server
 * derives it from the session (auth.uid(), §3 / D-2); the FE only sends
 * name + date_of_birth (+ optional care fields + a photo PATH).
 *
 * SENSITIVE child health data (allergies / medical_notes / photo) is handled with
 * care: it is never placed in a URL, page title, toast, or any log, and the photo
 * is referenced by an opaque Storage object PATH only (D-1, §M+2).
 *
 * The mother-scoped reads/writes route through authzFetch so a denial (401/403)
 * redirects rather than ever painting another mother's data (AC-3 UI gate; the
 * backend RolesGuard + RLS remain the real enforcement).
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Shared field limits (mirror the backend Zod contract / EDGE-1, EDGE-4) ----
/** Free-text sensitive/care fields cap (child.dto.ts FREE_TEXT_MAX). */
export const FREE_TEXT_MAX = 2000;
/** Name cap (child.dto.ts NAME_MAX). */
export const NAME_MAX = 200;
/** DOB plausibility lower bound — the §3 child population (child.dto.ts MAX_AGE_YEARS). */
export const MAX_AGE_YEARS = 18;

/** Mirrors backend ChildResponse (child.dto.ts). */
export interface ChildResponse {
  id: string;
  motherId: string;
  name: string;
  dateOfBirth: string; // ISO date
  allergies: string | null; // sensitive
  medicalNotes: string | null; // sensitive
  specialNeeds: string | null;
  preferences: string | null;
  photoUrl: string | null; // Storage object path; resolved to a signed URL on read
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Narrow an unknown body to a ChildResponse (a valid `id` is the marker the
 * server emitted a real row). Returns null on any non-conforming/empty body so
 * callers can map to a transport `error` rather than trust a partial shape.
 * Shared by the self-service and reception (operator) bindings to avoid drift.
 */
export function parseChildResponse(body: unknown): ChildResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as { id?: unknown };
  return typeof b.id === "string" ? (body as ChildResponse) : null;
}

// --- DOB plausibility (mirrors child.dto.ts isPlausibleDob) -------------------

/**
 * An ISO `yyyy-mm-dd` date that is NOT in the future AND not implausibly old
 * (>= today - 18y). EDGE-1. UTC calendar arithmetic so the bound is stable
 * regardless of timezone — matches the backend so the FE rejects the same set
 * the server would (no needless 4xx round-trip).
 */
export function isPlausibleDob(iso: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const dob = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(dob.getTime())) return false;
  // Reject normalized dates (e.g. 2026-02-31 -> Mar 3): the round-trip must match.
  if (dob.toISOString().slice(0, 10) !== iso) return false;

  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (dob.getTime() > today.getTime()) return false; // not in the future

  const floor = new Date(
    Date.UTC(now.getUTCFullYear() - MAX_AGE_YEARS, now.getUTCMonth(), now.getUTCDate()),
  );
  return dob.getTime() >= floor.getTime(); // not implausibly old
}

// --- Form validation (AC-4 / EDGE-1 / EDGE-4) --------------------------------

export interface AddChildFormValues {
  name: string;
  dateOfBirth: string;
  allergies: string;
  medicalNotes: string;
  specialNeeds: string;
  preferences: string;
}

/** Field -> i18n error key. Empty object ⇒ ok to submit. */
export interface AddChildFieldErrors {
  name?: "children.add.error.nameRequired";
  dateOfBirth?: "children.add.error.dobRequired" | "children.add.error.dobInvalid";
  allergies?: "children.add.error.textTooLong";
  medicalNotes?: "children.add.error.textTooLong";
  specialNeeds?: "children.add.error.textTooLong";
  preferences?: "children.add.error.textTooLong";
}

/** Order used by the error summary to focus the FIRST offending field (a11y). */
export const FIELD_ORDER: (keyof AddChildFieldErrors)[] = [
  "name",
  "dateOfBirth",
  "allergies",
  "medicalNotes",
  "specialNeeds",
  "preferences",
];

/**
 * Validate the add-child form. name non-blank (AC-4); date_of_birth a valid,
 * plausible, past date (AC-4, EDGE-1); each free-text field <= 2000 chars,
 * rejected not truncated (EDGE-4).
 */
export function validateAddChild(
  values: AddChildFormValues,
  now: Date = new Date(),
): AddChildFieldErrors {
  const errors: AddChildFieldErrors = {};

  if (values.name.trim().length === 0) {
    errors.name = "children.add.error.nameRequired";
  }

  if (values.dateOfBirth.trim().length === 0) {
    errors.dateOfBirth = "children.add.error.dobRequired";
  } else if (!isPlausibleDob(values.dateOfBirth, now)) {
    errors.dateOfBirth = "children.add.error.dobInvalid";
  }

  // EDGE-4 — over-limit rejected inline, never silently truncated.
  if (values.allergies.length > FREE_TEXT_MAX) errors.allergies = "children.add.error.textTooLong";
  if (values.medicalNotes.length > FREE_TEXT_MAX)
    errors.medicalNotes = "children.add.error.textTooLong";
  if (values.specialNeeds.length > FREE_TEXT_MAX)
    errors.specialNeeds = "children.add.error.textTooLong";
  if (values.preferences.length > FREE_TEXT_MAX)
    errors.preferences = "children.add.error.textTooLong";

  return errors;
}

/**
 * Build the create request body from form values + an optional already-uploaded
 * photo PATH. Trims name; OMITS empty optional fields (so they land null
 * server-side, AC-1) rather than sending empty strings. mother_id is NEVER
 * included — the server derives it from the session (§3, D-2).
 */
export function buildCreateBody(
  values: AddChildFormValues,
  photoPath: string | null,
): Record<string, string> {
  const body: Record<string, string> = {
    name: values.name.trim(),
    dateOfBirth: values.dateOfBirth.trim(),
  };
  const opt = (key: keyof AddChildFormValues) => {
    const v = values[key];
    return typeof v === "string" && v.trim().length > 0 ? v : null;
  };
  const allergies = opt("allergies");
  const medicalNotes = opt("medicalNotes");
  const specialNeeds = opt("specialNeeds");
  const preferences = opt("preferences");
  if (allergies !== null) body.allergies = allergies;
  if (medicalNotes !== null) body.medicalNotes = medicalNotes;
  if (specialNeeds !== null) body.specialNeeds = specialNeeds;
  if (preferences !== null) body.preferences = preferences;
  // Only a non-empty Storage PATH (never a public URL, never bytes — D-1).
  if (photoPath && photoPath.length > 0) body.photoUrl = photoPath;
  return body;
}

// --- List (AC-1 / AC-3 / AC-5) -----------------------------------------------

/**
 * List outcome. `ok` carries the mother's active children; `error` is an FE-only
 * transport fault. A 401/403 never reaches here — authzFetch redirects (and
 * throws AuthzRedirect) before this resolves, so another mother's data is never
 * painted (AC-3).
 */
export type ListChildrenOutcome =
  | { status: "ok"; children: ChildResponse[] }
  | { status: "error" };

export async function listChildren(
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ListChildrenOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/profiles/children`,
    { method: "GET" },
    deps.authz,
  );
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { children?: unknown };
    if (Array.isArray(body.children)) {
      return { status: "ok", children: body.children as ChildResponse[] };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Create (AC-1 / AC-2 / AC-4 / AC-5) --------------------------------------

/**
 * Create outcome. `created` carries the new child (AC-1); `validation_error`
 * carries server-keyed field errors as a fallback when client validation missed
 * something (AC-4); `error` is an FE-only transport fault. A non-mother attempt
 * is redirected by authzFetch and never resolves to a status here.
 */
export type CreateChildOutcome =
  | { status: "created"; child: ChildResponse }
  | { status: "validation_error"; errors: Record<string, string> }
  | { status: "error" };

/** Normalize the two backend 400 shapes into a flat field -> message map. */
function parseFieldErrors(body: unknown): Record<string, string> | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  // ZodValidationPipe shape: { status: 'invalid_request', fields: [{path,message}] }
  if (b.status === "invalid_request" && Array.isArray(b.fields)) {
    const out: Record<string, string> = {};
    for (const f of b.fields as { path?: unknown; message?: unknown }[]) {
      if (typeof f.path === "string") out[f.path] = String(f.message ?? "");
    }
    return out;
  }
  // Service shape (e.g. photoUrl prefix): { status: 'validation_error', errors }
  if (b.status === "validation_error" && b.errors && typeof b.errors === "object") {
    return b.errors as Record<string, string>;
  }
  return null;
}

export async function submitCreateChild(
  body: Record<string, string>,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<CreateChildOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/profiles/children`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    deps.authz,
  );

  if (res.status === 201) {
    try {
      const child = (await res.json()) as ChildResponse;
      if (child && typeof child.id === "string") return { status: "created", child };
      return { status: "error" };
    } catch {
      return { status: "error" };
    }
  }

  if (res.status === 400) {
    try {
      const errors = parseFieldErrors(await res.json());
      if (errors) return { status: "validation_error", errors };
    } catch {
      /* fall through to generic error */
    }
    return { status: "validation_error", errors: {} };
  }

  return { status: "error" };
}

// --- Photo upload (EDGE-3, D-1) ----------------------------------------------

/** Private bucket holding child photos (migration 0006; D-1). */
export const CHILD_PHOTOS_BUCKET = "child-photos";

/** Generate a Storage object PATH under the owning mother's own prefix. */
export function buildPhotoPath(motherId: string, fileName: string, rand: string): string {
  const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".") + 1) : "jpg";
  const safeExt = /^[a-z0-9]{1,5}$/i.test(ext) ? ext.toLowerCase() : "jpg";
  return `${motherId}/${rand}.${safeExt}`;
}

/**
 * Photo upload outcome. `uploaded` carries the Storage object PATH to pass as
 * photoUrl; `failed` means the upload faulted / was oversized / unsupported and
 * the caller proceeds WITHOUT a photo (non-blocking — EDGE-3, AC-1). This never
 * blocks row creation and never throws to the form.
 */
export type PhotoUploadOutcome = { status: "uploaded"; path: string } | { status: "failed" };

/** Injected Storage uploader so the upload is testable without Supabase. */
export interface PhotoUploaderDeps {
  /** Resolve the owning mother's id (auth.uid()) for the path prefix (D-1 / RLS). */
  motherId: string;
  /** Returns the object path on success, or throws / returns null on failure. */
  upload: (path: string, file: File) => Promise<{ error: unknown } | { path: string }>;
  /** Random path segment (injected for deterministic tests). */
  randomId?: () => string;
}

/** Max photo bytes accepted before we even attempt the upload (EDGE-3). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
/** Accepted image MIME types (EDGE-3 — unsupported types are non-blocking failures). */
export const PHOTO_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;

export function isAcceptablePhoto(file: File): boolean {
  if (file.size > PHOTO_MAX_BYTES) return false;
  return (PHOTO_ACCEPT as readonly string[]).includes(file.type);
}

/**
 * Upload a child photo to the private bucket under the mother's own prefix and
 * return the object PATH (never a public URL). Oversized/unsupported/failed
 * uploads resolve to `failed` (NOT a throw) so the form can proceed without the
 * photo (EDGE-3). The path always begins with the caller's motherId so the
 * backend's own-prefix check + Storage RLS accept it.
 */
export async function uploadChildPhoto(
  file: File,
  deps: PhotoUploaderDeps,
): Promise<PhotoUploadOutcome> {
  if (!isAcceptablePhoto(file)) return { status: "failed" };
  const rand = (deps.randomId ?? defaultRandomId)();
  const path = buildPhotoPath(deps.motherId, file.name, rand);
  try {
    const res = await deps.upload(path, file);
    if ("error" in res && res.error) return { status: "failed" };
    if ("path" in res && res.path) return { status: "uploaded", path: res.path };
    // Supabase returns { error: null } on success without echoing the path.
    if ("error" in res && res.error == null) return { status: "uploaded", path };
    return { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

function defaultRandomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

// === us_edit_child_profile (edit + archive) ==================================
//
// Edit  : PATCH /v1/profiles/children/:id -> 200 ChildResponse | 400 field errors
// Archive: POST  /v1/profiles/children/:id/archive -> 200 ArchiveChildResponse
//
// There is NO single-child GET endpoint and NO archived-children list endpoint on
// the merged backend; the active list (GET /v1/profiles/children) is the source of
// truth for the owner's own active children. The profile view resolves a child by
// finding it in that session-scoped list (getChild), so the FE never invents an
// endpoint the server can't serve and never leaks another mother's row (the server
// scopes by auth.uid()). An archived child is absent from the list (AC-4); a view
// of one resolves to `not_found`, which the UI renders as a neutral state.
//
// SENSITIVE handling is unchanged from create: allergies/medical_notes/photo are
// never placed in a URL, title, or log; only a Storage object PATH is ever sent.

// --- Edit (AC-1 / AC-2 / EDGE-3 / EDGE-4) ------------------------------------

/**
 * Build the PATCH body from the current child + the edited form values. Only
 * fields that ACTUALLY changed are included (a true no-op yields {}); a sensitive
 * or care field cleared to empty is sent as explicit `null` (EDGE-4 — a meaningful
 * audited change server-side, never a silent omission). name is trimmed and never
 * nulled (it stays required on the merged row, AC-1). mother_id is NEVER sent (§3).
 */
export function buildUpdateBody(
  current: ChildResponse,
  values: AddChildFormValues,
): Record<string, string | null> {
  const body: Record<string, string | null> = {};

  const name = values.name.trim();
  if (name !== current.name) body.name = name;

  const dob = values.dateOfBirth.trim();
  if (dob !== current.dateOfBirth) body.dateOfBirth = dob;

  // Care/sensitive free-text: empty form value -> null (clear, EDGE-4); a non-empty
  // value -> the value. Only emit when it differs from the current stored value.
  const careFields: { form: keyof AddChildFormValues; key: keyof ChildResponse }[] = [
    { form: "allergies", key: "allergies" },
    { form: "medicalNotes", key: "medicalNotes" },
    { form: "specialNeeds", key: "specialNeeds" },
    { form: "preferences", key: "preferences" },
  ];
  for (const { form, key } of careFields) {
    const raw = values[form];
    const next: string | null = typeof raw === "string" && raw.trim().length > 0 ? raw : null;
    const prev = (current[key] as string | null) ?? null;
    if (next !== prev) body[form] = next;
  }

  return body;
}

/** True when the merged form values produce no actual change (no-op PATCH). */
export function isNoChange(current: ChildResponse, values: AddChildFormValues): boolean {
  return Object.keys(buildUpdateBody(current, values)).length === 0;
}

/**
 * Edit outcome. `updated` carries the refreshed child (AC-1); `validation_error`
 * carries server-keyed field errors (AC-1 fallback); `not_found` is a 404 (the id
 * is not the owner's / does not exist — EDGE-1, no disclosure); `error` is an
 * FE-only transport fault. A non-mother attempt is redirected by authzFetch.
 */
export type UpdateChildOutcome =
  | { status: "updated"; child: ChildResponse }
  | { status: "validation_error"; errors: Record<string, string> }
  | { status: "not_found" }
  | { status: "error" };

export async function submitUpdateChild(
  childId: string,
  body: Record<string, string | null>,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<UpdateChildOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/profiles/children/${encodeURIComponent(childId)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    deps.authz,
  );

  if (res.status === 200) {
    try {
      const child = (await res.json()) as ChildResponse;
      if (child && typeof child.id === "string") return { status: "updated", child };
      return { status: "error" };
    } catch {
      return { status: "error" };
    }
  }

  if (res.status === 404) return { status: "not_found" };

  if (res.status === 400) {
    try {
      const errors = parseFieldErrors(await res.json());
      if (errors) return { status: "validation_error", errors };
    } catch {
      /* fall through */
    }
    return { status: "validation_error", errors: {} };
  }

  return { status: "error" };
}

// --- Single-child resolve via the active list (AC-4 / EDGE-1) ----------------

/** Profile-view resolve outcome — found in the owner's active list, or not. */
export type GetChildOutcome =
  | { status: "ok"; child: ChildResponse }
  | { status: "not_found" }
  | { status: "error" };

/**
 * Resolve one child by id from the mother's own active list. Returns `not_found`
 * when the id is not among her active children (archived, never existed, or not
 * hers — all indistinguishable, no enumeration, EDGE-1). The server scopes the
 * list by auth.uid(); a 401/403 redirects via authzFetch before this resolves.
 */
export async function getChild(
  childId: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<GetChildOutcome> {
  const out = await listChildren(deps);
  if (out.status !== "ok") return { status: "error" };
  const child = out.children.find((c) => c.id === childId);
  return child ? { status: "ok", child } : { status: "not_found" };
}

// --- Archive (AC-3 / AC-5 / EDGE-2) ------------------------------------------

/** Mirrors backend ArchiveChildResponse (child.dto.ts). */
export interface ArchiveChildResponse {
  status: "archived" | "already_archived" | "child_in_care";
  childId: string;
  archivedAt: string | null;
}

/**
 * Archive outcome. The three backend `status` values are surfaced verbatim so the
 * UI can route each to its own screen: `archived` (success, AC-3), `child_in_care`
 * (blocked notice — release first, AC-5), `already_archived` (idempotent neutral
 * result, EDGE-2). `not_found` is a 404 (not the owner's, EDGE-1). `error` is a
 * transport fault. Note `child_in_care` is a 200 BODY status, not an HTTP error —
 * the backend returns the refusal in the response body (handled here, AC-5).
 */
export type ArchiveChildOutcome =
  | { status: "archived"; response: ArchiveChildResponse }
  | { status: "already_archived"; response: ArchiveChildResponse }
  | { status: "child_in_care"; response: ArchiveChildResponse }
  | { status: "not_found" }
  | { status: "error" };

export async function submitArchiveChild(
  childId: string,
  deps: IdentityClientDeps & { authz: AuthzFetchDeps },
): Promise<ArchiveChildOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/profiles/children/${encodeURIComponent(childId)}/archive`,
    { method: "POST" },
    deps.authz,
  );

  if (res.status === 404) return { status: "not_found" };
  if (res.status !== 200) return { status: "error" };

  try {
    const body = (await res.json()) as ArchiveChildResponse;
    if (body && (body.status === "archived" || body.status === "already_archived" || body.status === "child_in_care")) {
      return { status: body.status, response: body };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Archived state indicator (AC-4) -----------------------------------------

/** A child is archived iff archived_at is set — drives the archived indicator. */
export function isArchived(child: Pick<ChildResponse, "archivedAt">): boolean {
  return child.archivedAt != null;
}

/** Pre-fill an edit form from a child row (sensitive values shown to the owner). */
export function childToFormValues(child: ChildResponse): AddChildFormValues {
  return {
    name: child.name,
    dateOfBirth: child.dateOfBirth,
    allergies: child.allergies ?? "",
    medicalNotes: child.medicalNotes ?? "",
    specialNeeds: child.specialNeeds ?? "",
    preferences: child.preferences ?? "",
  };
}
