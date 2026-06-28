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
export const CreateChildRequest = z
  .object({
    name: z.string().trim().min(1).max(NAME_MAX),
    dateOfBirth: z.string().date(), // ISO yyyy-mm-dd; refined below (EDGE-1)
    allergies: z.string().max(FREE_TEXT_MAX).optional(),
    medicalNotes: z.string().max(FREE_TEXT_MAX).optional(),
    specialNeeds: z.string().max(FREE_TEXT_MAX).optional(),
    preferences: z.string().max(FREE_TEXT_MAX).optional(),
    /** Storage object PATH under the caller's own prefix, NOT a public URL. */
    photoUrl: z.string().max(PHOTO_URL_MAX).optional(),
  })
  .refine((v) => isPlausibleDob(v.dateOfBirth), {
    path: ['dateOfBirth'],
    message: 'date_of_birth must be a past, plausible date',
  });
export type CreateChildRequest = z.infer<typeof CreateChildRequest>;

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
