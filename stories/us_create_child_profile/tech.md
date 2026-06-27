---
story_id: us_create_child_profile
status: draft
author: tech-architect
created: 2026-06-26
services:
  - profiles
sensitivity: true
verdict: ready
complexity: small
services_modified: [profiles]
services_read: [identity]
service_description_review_needed: yes
---

# Tech Design — Create a child profile

## Summary

Profiles owns `CHILDREN` as a module in the **modular monolith** (one NestJS app, one Supabase
Postgres). Create is a single `POST /v1/profiles/children` that inserts a `CHILDREN` row with
`mother_id` taken **from the authenticated session** (`auth.uid()`), never from the request body
(§3). Required fields are `name` + `date_of_birth`; the rest (`allergies`, `medical_notes`,
`special_needs`, `preferences`, `photo_url`) are optional. The photo is uploaded out-of-band to a
**private Supabase Storage bucket** RLS-scoped to the owning mother; only the resulting object
**path** is stored in `CHILDREN.photo_url` (never a public URL, never the bytes in the DB). Creation
writes an `AUDIT_LOG` `child.created` entry through the shared audit utility (§M+2) that **redacts**
the sensitive fields (`allergies`, `medical_notes`, `photo_url`) — the log records *that* a child was
created and by whom, never the raw health values. Tenant isolation is enforced twice: a NestJS guard
derives `mother_id` from the JWT, and Postgres **RLS** on `CHILDREN` (`mother_id = auth.uid()`)
backstops it. **No §M+3 golden race applies to this story** — there is no uniqueness/sequence/shared
resource being contended (name is intentionally non-unique, EDGE-2; a mother may create many
children, AC-5), so no partial-unique / exclusion constraint and no parallel-transaction race test is
required here. The one tradeoff: the photo is a two-step (upload to Storage, then create row
referencing the path), so a failed upload must not block row creation (EDGE-3).

## Proposed Approach

- **NestJS `profiles` module** exposes `POST /v1/profiles/children`. A `RolesGuard` + session
  context resolves the caller; `mother_id := auth.uid()` for the self-service path (this story).
  Operator-on-behalf is `us_reception_manage_child` and out of scope here (OOS-2).
- **Validation (Zod DTO)** runs before any write: `name` non-empty after trim; `date_of_birth` a
  valid calendar date that is **not in the future** and **not implausibly old** (bound: DOB ≥
  `today − 18y`, the §3 child population; resolves spec Q-2 / EDGE-1). Free-text sensitive/care
  fields are length-bounded (**2000 chars** each — resolves EDGE-4 / Q-2); over-limit is rejected
  inline, never silently truncated. On any failure → `400` with a field-keyed error map and **no**
  `CHILDREN` row (AC-4).
- **Photo upload (two-step, optional).** The client uploads the file to the private Storage bucket
  `child-photos` (RLS: path prefixed by the mother's id) and receives an object path; that path is
  passed as `photo_url`. If the upload failed or the file is oversized/unsupported, the client omits
  `photo_url` and the row is **still created** (AC-1); the client surfaces a non-blocking "photo not
  saved" notice and may retry (EDGE-3). The server validates that a supplied `photo_url` is a path
  under the caller's own prefix (defence against pointing at another mother's object).
- **Insert + audit in one transaction.** Insert the `CHILDREN` row, then write `AUDIT_LOG`
  `child.created` (`actor_user_id = mother`, `entity = 'children'`, `entity_id = child.id`, `before =
  null`, `after =` the row **with `allergies`/`medical_notes`/`photo_url` redacted** to presence
  markers e.g. `"[redacted]"` / `{ set: true }`). Both in the same DB transaction so an audit failure
  rolls back the create (no unaudited sensitive write).
- **Emit `profiles.child.created`** (in-process event, payload `child_id`, `mother_id`) for any
  downstream consumer (none in v1; childcare reads on demand).
- **Drizzle** models `CHILDREN`; the table, the `archived_at` column reservation (added by
  `us_edit_child_profile`; this story leaves it null), RLS policies, indexes, and the Storage bucket
  policy are emitted as SQL into `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// Shared field limits (resolves spec Q-2 / EDGE-4)
export const FREE_TEXT_MAX = 2000;
export const NAME_MAX = 200;

// POST /v1/profiles/children
export const CreateChildRequest = z.object({
  name: z.string().trim().min(1).max(NAME_MAX),
  dateOfBirth: z.string().date(),            // ISO date; refined below
  allergies: z.string().max(FREE_TEXT_MAX).optional(),
  medicalNotes: z.string().max(FREE_TEXT_MAX).optional(),
  specialNeeds: z.string().max(FREE_TEXT_MAX).optional(),
  preferences: z.string().max(FREE_TEXT_MAX).optional(),
  photoUrl: z.string().max(1024).optional(), // Storage object PATH, not a public URL
}).refine((v) => isPlausibleDob(v.dateOfBirth), {
  path: ['dateOfBirth'],
  message: 'date_of_birth must be a past, plausible date',
});
// isPlausibleDob: not in the future AND >= today - 18y (EDGE-1)
export type CreateChildRequest = z.infer<typeof CreateChildRequest>;

// 201 Created
export interface ChildResponse {
  id: string;                 // uuid
  motherId: string;           // === auth.uid(); never echoed from request
  name: string;
  dateOfBirth: string;        // ISO date
  allergies: string | null;   // sensitive — returned only to mother + authorized operators
  medicalNotes: string | null;// sensitive
  specialNeeds: string | null;
  preferences: string | null;
  photoUrl: string | null;    // Storage object path; resolve to a signed URL on read
  archivedAt: string | null;  // always null at create; managed by us_edit_child_profile
  createdAt: string;
  updatedAt: string;
}

// Validation failure shape (AC-4)
export interface FieldErrorResponse {
  status: 'validation_error';
  errors: Record<string, string>; // e.g. { name: 'required', dateOfBirth: 'not_in_future' }
}
```

### Invariants

- `mother_id` is **always** `auth.uid()` for self-service create — never read from the request body (§3, AC-1/AC-3).
- `name` and `date_of_birth` are required and valid (non-blank name; past, plausible DOB); a failed validation creates **no** `CHILDREN` row (AC-4, EDGE-1).
- `name` is **not unique** — a mother may have two children with the same name (EDGE-2); a mother may have unbounded children (AC-5).
- `allergies`, `medical_notes`, `photo_url` are **sensitive**: stored as given, but **redacted** in every `AUDIT_LOG` entry — raw health values never appear in logs (AC-2, EDGE-5, §M+2).
- `photo_url` stores a **Storage object path** under the owning mother's prefix in the private `child-photos` bucket — never the file bytes, never a public URL.
- A failed/oversized/unsupported photo upload does **not** block row creation; the photo is optional (AC-1, EDGE-3).
- Every read of a child is scoped to the owning mother (`mother_id = auth.uid()`) via guard + RLS; non-owner reads are denied (AC-3) — full enforcement of cross-mother reads lands with `us_reception_manage_child` and the childcare epic.
- Create + audit are one transaction: an audit-write failure rolls back the create (no unaudited sensitive write).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.children` | add | Source-of-truth child profile (§M `CHILDREN`); owned by `mother_id` → `public.users.id`. |
| `public.audit_log` | (exists) | Created by `us_mother_signup`; this story writes `child.created` rows only. |
| Storage bucket `child-photos` | add | Private bucket; RLS policy scopes objects to the owning mother's id prefix. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| children | id | uuid | no | gen_random_uuid() | PK |
| children | mother_id | uuid | no | — | FK → `public.users.id` ON DELETE RESTRICT; the §3 ownership spine |
| children | name | text | no | — | non-blank; not unique (EDGE-2) |
| children | date_of_birth | date | no | — | past + plausible (CHECK below) |
| children | allergies | text | yes | — | **sensitive**; CHECK length ≤ 2000 |
| children | medical_notes | text | yes | — | **sensitive**; CHECK length ≤ 2000 |
| children | special_needs | text | yes | — | CHECK length ≤ 2000 |
| children | preferences | text | yes | — | CHECK length ≤ 2000 |
| children | photo_url | text | yes | — | **sensitive**; Storage object path only |
| children | archived_at | timestamptz | yes | — | reserved; set by `us_edit_child_profile` (null here) |
| children | created_at | timestamptz | no | now() | |
| children | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| children | mother_id | btree | list a mother's children (the dominant query); tenancy scope |
| children | (mother_id) WHERE archived_at IS NULL | partial btree | active-children list (used now; consumed by `us_edit_child_profile` AC-4) |

### Migration steps

1. `CREATE TABLE public.children (...)` with FK to `public.users` + `CHECK (date_of_birth <= current_date)` and length CHECKs — reversible: `DROP TABLE`.
2. Add the partial index on `(mother_id) WHERE archived_at IS NULL` — reversible: `DROP INDEX`.
3. Enable RLS on `public.children`: policy `insert/select/update own rows (mother_id = auth.uid())`; service role bypass (for operator-on-behalf in `us_reception_manage_child`). — reversible: disable RLS / drop policies.
4. `INSERT INTO storage.buckets (id, name, public) VALUES ('child-photos','child-photos', false);` + Storage RLS policy: a user may read/write objects whose path begins with their own `auth.uid()` prefix. — reversible: drop policy + delete bucket.
5. (No migration) confirm `AUDIT_LOG` exists from `us_mother_signup` (DEP-1).

## Test Charter

### Happy path
- Create with only `name` + `date_of_birth` ⇒ `CHILDREN` row with `mother_id = auth.uid()`, optional fields null, `AUDIT_LOG child.created` written (actor = mother, sensitive redacted), child appears in the mother's list, `archived_at` null, `201`. (AC-1)
- Create with all optional fields incl. a photo path ⇒ each value stored; `photo_url` = the Storage path; `allergies`/`medical_notes`/`photo_url` **redacted** in the audit `after` (AC-2).
- A mother who already has children creates another ⇒ a new independent row under the same `mother_id`, no limit. (AC-5)

### Boundary / edge cases
- `date_of_birth` = today passes; tomorrow rejected (`not_in_future`); implausibly old (> 18y) rejected — no row. (AC-4, EDGE-1)
- `name` blank / whitespace-only ⇒ `required` field error, no row. (AC-4)
- Two children with the identical `name` ⇒ both created; disambiguated by id. (EDGE-2)
- Free-text field at exactly 2000 chars passes; 2001 rejected inline (not truncated). (EDGE-4)
- Photo upload fails / oversized / unsupported ⇒ `photo_url` omitted, row still created, audit still written. (AC-1, EDGE-3)
- A supplied `photo_url` pointing outside the caller's own prefix ⇒ rejected. (tenancy / Storage RLS)

### Failure modes
- `allergies`/`medical_notes`/`photo_url` raw values **never** appear in `AUDIT_LOG` (redaction assertion scans the written `after` JSON). (AC-2, EDGE-5, §M+2)
- A non-owner attempting to read a created child ⇒ denied by guard + RLS; nothing about the child revealed. (AC-3)
- Forced audit-write failure ⇒ the `CHILDREN` insert rolls back (no unaudited sensitive row). (invariant)
- **No concurrency/golden-race test required** — no contended unique/sequence/shared resource (name non-unique, unbounded children). Stated explicitly so the reviewer sees the omission is deliberate, not a gap.

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase Postgres + RLS | real (local `supabase start` → `supabase db reset`) | own-row insert/select; non-owner denial |
| Supabase Storage (`child-photos`) | real (local stack) | private bucket; path-prefix RLS; signed-URL resolve on read |
| identity (`public.users`) | real | FK resolves `mother_id`; role from JWT |
| AUDIT_LOG (shared utility) | real | `child.created` written with redaction |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Child **health data** (`allergies`, `medical_notes`) and the **photo** (`photo_url`) — sensitive personal data of a minor (§4, §M+2).
- The `mother_id` ownership link (tenancy / privacy spine, §3).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Cross-tenant read — one mother sees another's child + health data (IDOR) | med | high | `mother_id := auth.uid()` (never from body) + RLS own-row policy; non-owner read denied |
| Forged ownership — client sets `mother_id` to attach to another mother | low | high | `mother_id` ignored if sent; always derived from session (AC-1/AC-3) |
| Sensitive health data leaking into the audit trail | med | high | Redact `allergies`/`medical_notes`/`photo_url` in `AUDIT_LOG` (AC-2, EDGE-5) |
| Photo exposure via public/guessable URL | med | high | Private bucket; store **path** only; serve via short-lived signed URL; RLS path-prefix scoping |
| Photo pointer to another mother's object | low | med | Validate `photo_url` path begins with the caller's own prefix |
| Oversized free-text / payload DoS | low | low | Field length caps (2000) + body size limit |

### Controls required
- `mother_id` is session-derived only; request body `mother_id` is rejected/ignored.
- RLS on `public.children` (own-row) backing the application guard.
- Private `child-photos` Storage bucket with path-prefix RLS; reads via signed URLs only.
- Audit redaction of all three sensitive fields, asserted by test.

## Risks

### RISK-1 (low): Two-step photo upload orphans
A photo uploaded to Storage but never referenced (row create abandoned / photo-only failure) leaves
an orphan object. Blast radius: storage cost + a stray (still private) object. Mitigation: a periodic
sweep of unreferenced `child-photos` objects (post-v1 housekeeping); non-blocking for this story.

### RISK-2 (low): DOB plausibility bound is a product guess
The `≤ 18y` lower bound (EDGE-1) is a tech-set default resolving spec Q-2; an edge child population
(e.g. older dependents) could be excluded. Mitigation: bound is a single constant, trivially revised;
flagged for product confirmation. Non-blocking (verdict stays ready).

## Non-Functional Requirements
- **NFR-1**: Create endpoint p95 < 300ms excluding the client-side photo upload (upload is out-of-band to Storage).
- **NFR-2**: Photo served only via signed URLs with a short TTL (≤ 1h); never a public bucket URL.

## Dependencies
- **DEP-1**: `public.users` + `public.audit_log` exist (created by `us_mother_signup`).
- **DEP-2**: Supabase Storage enabled; the `child-photos` private bucket + RLS policy migrated before photo upload works end-to-end.
- **DEP-3**: The shared audit utility (with field redaction) from the identity work is reused here.

## Decisions Log

### D-1: Photo storage — Supabase Storage path, not DB bytes/public URL
**Chosen: private Supabase Storage bucket; store only the object path in `photo_url`**
Rationale: resolves spec Q-1; keeps sensitive child photos out of the DB and off any public URL; RLS
scopes objects to the owning mother; reads go through short-lived signed URLs.
Considered and rejected: DB blob (bloats the row, no CDN, harder RLS); public bucket (sensitive photo exposed by guessable URL).

### D-2: `mother_id` from the session, never the body
**Chosen: `mother_id := auth.uid()`; request `mother_id` ignored**
Rationale: §3 tenancy spine — ownership is derived from the authenticated session, never client input (AC-1/AC-3).
Considered and rejected: trusting a body `mother_id` (enables cross-tenant attach / IDOR).

### D-3: No golden-race constraint for this story
**Chosen: no partial-unique/exclusion constraint and no parallel-transaction test**
Rationale: name is deliberately non-unique (EDGE-2) and a mother may create unbounded children (AC-5);
nothing here contends a unique/sequence/shared resource, so none of §M+3.1–3.6 applies.
Considered and rejected: adding a defensive uniqueness constraint — would wrongly block EDGE-2.

### D-4: DOB plausibility + free-text caps (resolves spec Q-2)
**Chosen: DOB not-in-future and ≥ today−18y; free-text fields ≤ 2000 chars; name ≤ 200**
Rationale: gives EDGE-1/EDGE-4 concrete, testable bounds; over-limit rejected inline, not truncated.
Considered and rejected: leaving bounds unset (untestable; silent truncation risk).

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (photo storage) and Q-2 (DOB/length bounds) are resolved here in
D-1/D-4. The §M+2 retention-period OPEN and right-to-erasure (Q in `us_edit_child_profile`) are
carried forward, not blocking this story.)
