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
