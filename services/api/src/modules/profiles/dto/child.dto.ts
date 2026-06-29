import { z } from 'zod';

/**
 * Typed contract for us_create_child_profile (see
 * stories/us_create_child_profile/tech.md §Typed Contract Slot).
 *
 * mother_id is NEVER in the request body — it is derived from the session
 * (auth.uid()) server-side (§3, AC-1/AC-3, D-2). The photo is uploaded
 * out-of-band to the private child-photos bucket; only the resulting object
 * PATH is passed here as photoUrl (D-1).
 */

/** Free-text sensitive/care fields cap (resolves spec Q-2 / EDGE-4). */
export const FREE_TEXT_MAX = 2000;
export const NAME_MAX = 200;
/** DOB plausibility lower bound — the §3 child population (resolves spec Q-2 / EDGE-1). */
export const MAX_AGE_YEARS = 18;
export const PHOTO_URL_MAX = 1024;

/**
 * isPlausibleDob: an ISO `yyyy-mm-dd` date that is NOT in the future AND not
 * implausibly old (≥ today − 18y). EDGE-1. Uses UTC calendar arithmetic so the
 * bound is stable regardless of server timezone.
 */
export function isPlausibleDob(iso: string, now: Date = new Date()): boolean {
  // z.string().date() has already guaranteed a real calendar date in yyyy-mm-dd.
  const dob = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(dob.getTime())) return false;

  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  if (dob.getTime() > today.getTime()) return false; // not in the future

  const floor = new Date(
    Date.UTC(now.getUTCFullYear() - MAX_AGE_YEARS, now.getUTCMonth(), now.getUTCDate()),
  );
  return dob.getTime() >= floor.getTime(); // not implausibly old
}

// POST /v1/profiles/children -------------------------------------------------
// On any failure → 400 with field errors and NO children row (AC-4). The
// refinement keys its error to `dateOfBirth` so the client can place it inline.
//
// The base OBJECT is extracted so the operator (desk) variant can `.extend` it
// before re-applying the same DOB refinement (a ZodEffects cannot be extended) —
// us_reception_manage_child reuses the field rules verbatim (AC-3, D-2).
const CreateChildBase = z.object({
  name: z.string().trim().min(1).max(NAME_MAX),
  dateOfBirth: z.string().date(), // ISO yyyy-mm-dd; refined below (EDGE-1)
  allergies: z.string().max(FREE_TEXT_MAX).optional(),
  medicalNotes: z.string().max(FREE_TEXT_MAX).optional(),
  specialNeeds: z.string().max(FREE_TEXT_MAX).optional(),
  preferences: z.string().max(FREE_TEXT_MAX).optional(),
  /** Storage object PATH under the owning mother's prefix, NOT a public URL. */
  photoUrl: z.string().max(PHOTO_URL_MAX).optional(),
});

export const CreateChildRequest = CreateChildBase.refine(
  (v) => isPlausibleDob(v.dateOfBirth),
  { path: ['dateOfBirth'], message: 'date_of_birth must be a past, plausible date' },
);
export type CreateChildRequest = z.infer<typeof CreateChildRequest>;

// POST /v1/profiles/reception/children  (operator-on-behalf variant) ----------
// us_reception_manage_child (see stories/us_reception_manage_child/tech.md
// §Typed Contract Slot). Same body as self-service create PLUS the explicit,
// CONFIRMED target mother (EDGE-1). There is NO actorId field anywhere — the
// audit actor is always the authenticated operator (auth.uid()), never the
// body (EDGE-4, §M+2). The server validates motherId resolves to a real
// USERS.role = 'mother' account before any write (EDGE-2 → mother_not_found).
export const CreateChildOnBehalfRequest = CreateChildBase.extend({
  /** the CONFIRMED target mother (EDGE-1); validated role='mother' server-side. */
  motherId: z.string().uuid(),
}).refine((v) => isPlausibleDob(v.dateOfBirth), {
  path: ['dateOfBirth'],
  message: 'date_of_birth must be a past, plausible date',
});
export type CreateChildOnBehalfRequest = z.infer<typeof CreateChildOnBehalfRequest>;

/**
 * Errors specific to the operator (desk) path (tech.md §Typed Contract Slot).
 * `forbidden` is raised by the RolesGuard (AC-4, EDGE-5); `mother_not_found`
 * when the target motherId has no USERS row with role='mother' (EDGE-2).
 */
export interface OperatorErrorResponse {
  status: 'forbidden' | 'mother_not_found' | 'validation_error';
  message?: string;
}

/** 201 Created. Sensitive fields are returned to the owning mother (not to logs). */
export interface ChildResponse {
  id: string;
  motherId: string; // === auth.uid(); never echoed from request
  name: string;
  dateOfBirth: string; // ISO date
  allergies: string | null; // sensitive
  medicalNotes: string | null; // sensitive
  specialNeeds: string | null;
  preferences: string | null;
  photoUrl: string | null; // Storage object path; resolve to a signed URL on read
  archivedAt: string | null; // always null at create
  createdAt: string;
  updatedAt: string;
}

export interface ListChildrenResponse {
  children: ChildResponse[];
}

// PATCH /v1/profiles/children/:id --------------------------------------------
// us_edit_child_profile (see stories/us_edit_child_profile/tech.md §Typed Contract).
//
// Partial update: every field is optional. The MERGED result (current row +
// patch) must still satisfy the create rules — name non-blank, DOB past +
// plausible, free-text ≤ 2000 (AC-1). A field present-but-null CLEARS it
// (allergies/medical_notes/special_needs/preferences/photoUrl) — a meaningful,
// audited change for sensitive fields (EDGE-4). `name`/`dateOfBirth` cannot be
// nulled (they are required on the merged row). DOB plausibility is only checked
// when dateOfBirth is supplied; the merged-row name check happens in the service
// (a patch that omits name must not blank an existing name).
export const UpdateChildRequest = z
  .object({
    name: z.string().trim().min(1).max(NAME_MAX).optional(),
    dateOfBirth: z.string().date().optional(), // ISO yyyy-mm-dd; refined below
    allergies: z.string().max(FREE_TEXT_MAX).nullable().optional(), // null = clear (EDGE-4)
    medicalNotes: z.string().max(FREE_TEXT_MAX).nullable().optional(),
    specialNeeds: z.string().max(FREE_TEXT_MAX).nullable().optional(),
    preferences: z.string().max(FREE_TEXT_MAX).nullable().optional(),
    photoUrl: z.string().max(PHOTO_URL_MAX).nullable().optional(),
  })
  .refine((v) => v.dateOfBirth === undefined || isPlausibleDob(v.dateOfBirth), {
    path: ['dateOfBirth'],
    message: 'date_of_birth must be a past, plausible date',
  });
export type UpdateChildRequest = z.infer<typeof UpdateChildRequest>;

// POST /v1/profiles/children/:id/archive -------------------------------------
/** Archive (soft-delete) outcome. `archivedAt` is set only on a fresh archive. */
export interface ArchiveChildResponse {
  status: 'archived' | 'already_archived' | 'child_in_care';
  childId: string;
  archivedAt: string | null;
}

/** The mutable fields of a child, for diffing an edit (AC-2 / EDGE-3 / EDGE-4). */
export type EditableChildFields = {
  name: string;
  dateOfBirth: string;
  allergies: string | null;
  medicalNotes: string | null;
  specialNeeds: string | null;
  preferences: string | null;
  photoUrl: string | null;
};

/** Which fields hold sensitive child health data (§M+2 redaction). */
export const SENSITIVE_CHILD_FIELDS = ['allergies', 'medicalNotes', 'photoUrl'] as const;
type SensitiveField = (typeof SENSITIVE_CHILD_FIELDS)[number];

function isSensitive(field: string): field is SensitiveField {
  return (SENSITIVE_CHILD_FIELDS as readonly string[]).includes(field);
}

/**
 * §M+2 redaction for a single audited value. Non-sensitive fields are recorded
 * verbatim (the audit needs to show what `preferences` became). A SENSITIVE field
 * is collapsed to a presence marker — `null` when empty, `{ set: true }` when
 * present — so the raw health value (or the photo path) NEVER lands in the trail,
 * while clearing a previously-set value is still visible as a real change
 * (before `{ set: true }` → after `null`, EDGE-4).
 */
function redactValue(field: string, value: unknown): unknown {
  if (!isSensitive(field)) return value;
  return value == null ? null : { set: true };
}

export interface ChildUpdateDiff {
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/**
 * Compute the field-level diff for a `child.updated` audit entry. Only the fields
 * that ACTUALLY changed appear in before/after, each redacted per §M+2. An empty
 * `changedFields` means a true no-op (no row write, no audit) — the service skips
 * the update entirely (EDGE: PATCH with no real change).
 */
export function diffChildForAudit(
  before: EditableChildFields,
  after: EditableChildFields,
): ChildUpdateDiff {
  const fields: (keyof EditableChildFields)[] = [
    'name',
    'dateOfBirth',
    'allergies',
    'medicalNotes',
    'specialNeeds',
    'preferences',
    'photoUrl',
  ];
  const changedFields: string[] = [];
  const beforeOut: Record<string, unknown> = {};
  const afterOut: Record<string, unknown> = {};
  for (const f of fields) {
    if (before[f] !== after[f]) {
      changedFields.push(f);
      beforeOut[f] = redactValue(f, before[f]);
      afterOut[f] = redactValue(f, after[f]);
    }
  }
  return { changedFields, before: beforeOut, after: afterOut };
}

/** Validation failure shape (AC-4). */
export interface FieldErrorResponse {
  status: 'validation_error';
  errors: Record<string, string>;
}

/**
 * §M+2 audit redaction. The audit `after` records THAT a child was created and by
 * whom — never the raw health values. allergies / medical_notes / photo_url are
 * collapsed to a presence marker so a regression that dumps raw values is caught
 * by the redaction test (EDGE-5, AC-2).
 */
export function redactChildForAudit(row: {
  id: string;
  motherId: string;
  name: string;
  dateOfBirth: string;
  allergies: string | null;
  medicalNotes: string | null;
  specialNeeds: string | null;
  preferences: string | null;
  photoUrl: string | null;
}): Record<string, unknown> {
  return {
    id: row.id,
    motherId: row.motherId,
    name: row.name,
    dateOfBirth: row.dateOfBirth,
    specialNeeds: row.specialNeeds,
    preferences: row.preferences,
    // sensitive — presence markers only, never the raw value (§M+2)
    allergies: row.allergies == null ? null : { set: true },
    medicalNotes: row.medicalNotes == null ? null : { set: true },
    photoUrl: row.photoUrl == null ? null : { set: true },
  };
}
