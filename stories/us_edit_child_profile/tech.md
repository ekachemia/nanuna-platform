---
story_id: us_edit_child_profile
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

# Tech Design — Edit or archive a child profile

## Summary

Editing and archiving extend the `CHILDREN` profile owned by the profiles module (modular monolith,
one Supabase Postgres). **Edit** is `PATCH /v1/profiles/children/:id`: a partial update on a child the
caller owns (`mother_id = auth.uid()`, §3), under the **same validation rules as create** (name + DOB
required and valid). It computes a **field-level diff** and writes an `AUDIT_LOG` `child.updated` entry
with **before/after** state per §M+2 — and **redacts** the sensitive fields (`allergies`,
`medical_notes`, `photo_url`): the trail records *that* and *which* sensitive field changed, never the
raw health values (AC-2). Any edit (even a non-sensitive-only one) writes an audit entry (EDGE-3);
blanking a previously-set sensitive value is a real, audited change, not a no-op (EDGE-4). **Archive**
is `POST /v1/profiles/children/:id/archive`: a **soft-delete** that sets `archived_at` (active →
archived) and never physically deletes, so `CUSTODY_RECORDS` and past `LINE_ITEMS` that reference the
child still resolve (AC-3, D-1). Archived children are excluded from the active-children list (AC-4)
via a partial index / `archived_at IS NULL` filter. Archive is **blocked while the child has an open
`in_care` CUSTODY_RECORD** (AC-5). The archive guard and the §7 check-in path are **serialized on the
same `public.children` row lock**: archive takes `SELECT ... FROM public.children WHERE id = :child
FOR UPDATE`, asserts no `in_care` CUSTODY_RECORD exists, then sets `archived_at` — all in one
transaction; the check-in path (`us_child_checkin_assign`) **also** takes `SELECT ... FOR UPDATE` on
the same `children` row and asserts `archived_at IS NULL` before inserting its custody row. Because
both contend on the same row lock, the archive-while-in-care interleaving cannot occur: exactly one
of archive / check-in wins. Re-archiving an already-archived child is idempotent (EDGE-2). Cross-tenant
edit/archive is denied with no leakage (EDGE-1). **No §M+3 golden race applies** to the *edit* path
(partial update on one owned row, last-write-wins per D-3). The archive-vs-check-in interleaving **is**
a real concurrency hazard and is covered by a **mandatory parallel-transaction test** (archive ∥
check-in — at most one succeeds; the child is never both archived and `in_care`).

## Proposed Approach

- **Edit (`PATCH /v1/profiles/children/:id`).** Load the row scoped by `mother_id = auth.uid()`
  (guard + RLS); a miss (not owned / not found) → `404`/`403` with **no** disclosure (EDGE-1).
  Validate the merged result with the **create DTO rules** (name non-blank; DOB past + plausible;
  free-text ≤ 2000) — invalid ⇒ `400`, no write (AC-1). Within one transaction: compute the changed
  field set, `UPDATE` the row + `updated_at`, then write `AUDIT_LOG` `child.updated` with
  `before`/`after` **limited to the changed fields**, redacting `allergies`/`medical_notes`/`photo_url`
  to presence/`[redacted]` markers (AC-2, §M+2). Emit `profiles.child.updated`.
- **Every edit audits (EDGE-3).** Even a `preferences`-only change writes `child.updated`; the
  before/after redaction emphasis (AC-2) applies specifically to the sensitive fields when they
  change. A PATCH with no actual field change is a no-op (no row write, no audit).
- **Clearing a sensitive field (EDGE-4).** Setting `allergies`/`medical_notes` to empty is a
  meaningful change: `before = "[redacted:set]"`, `after = "[redacted:empty]"` (markers, never the raw
  prior value) — audited, not skipped.
- **Photo replace.** Same two-step as create: new path uploaded to the private `child-photos` bucket,
  `photo_url` updated; the prior object is left for the housekeeping sweep (RISK-1, inherited).
- **Archive (`POST /v1/profiles/children/:id/archive`).** Scope to the owner (EDGE-1). In **one
  transaction**, in this exact order:
  1. **Lock the child row:** `SELECT ... FROM public.children WHERE id = :child AND mother_id =
     auth.uid() FOR UPDATE`. This is the serialization point shared with check-in (see below) — the
     check-in transaction in `us_child_checkin_assign` takes `FOR UPDATE` on this **same** row, so the
     two operations cannot interleave. A miss (not owned / not found) → `404`/`403`, no disclosure
     (EDGE-1).
  2. If `archived_at IS NOT NULL` → **idempotent no-op**, return `already_archived`, no second write,
     no duplicate audit (EDGE-2).
  3. **In-care assertion (under the lock):** if an open `CUSTODY_RECORD` (`status = 'in_care'`) exists
     for this `child_id`, **refuse** with `child_in_care`, set **no** `archived_at` (AC-5). Because the
     `children` row is locked and the racing check-in must acquire that same lock before it can insert
     its `in_care` row, this `EXISTS` read is now serialized against check-in — no TOCTOU window.
  4. Otherwise set `archived_at = now()`, write `AUDIT_LOG` `child.archived` (actor = mother), emit
     `profiles.child.archived`.

  > The lock is on `public.children`, not `custody_records`, **by design**: check-in does not insert
  > into `children`, so locking `children` only serializes the two paths **if check-in also locks the
  > same `children` row**. That cooperating `FOR UPDATE` is a contract requirement on
  > `us_child_checkin_assign` (its Proposed Approach makes its existing CHILDREN read `FOR UPDATE` and
  > asserts `archived_at IS NULL` before inserting). Neither half is correct alone — the two locks
  > together are what serialize archive and check-in.
- **Active-list filter (AC-4).** The mother's children list and all default selectable lists filter
  `archived_at IS NULL` (served by the partial index from `us_create_child_profile`). Archived rows
  remain retrievable only in explicit historical contexts.
- **Restore is out (Q-2, EDGE-5).** No un-archive endpoint in v1; restore is reception/support only.
- **Hard delete is out (D-3, Q-1).** Right-to-erasure is deferred to a later data-protection decision.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
import { FREE_TEXT_MAX, NAME_MAX, isPlausibleDob } from '@nanuna/profiles/create'; // reuse create rules

// PATCH /v1/profiles/children/:id  (partial; merged result must satisfy create rules)
export const UpdateChildRequest = z.object({
  name: z.string().trim().min(1).max(NAME_MAX).optional(),
  dateOfBirth: z.string().date().optional(),
  allergies: z.string().max(FREE_TEXT_MAX).nullable().optional(),     // null = clear (EDGE-4)
  medicalNotes: z.string().max(FREE_TEXT_MAX).nullable().optional(),
  specialNeeds: z.string().max(FREE_TEXT_MAX).nullable().optional(),
  preferences: z.string().max(FREE_TEXT_MAX).nullable().optional(),
  photoUrl: z.string().max(1024).nullable().optional(),
}).refine((v) => v.dateOfBirth === undefined || isPlausibleDob(v.dateOfBirth), {
  path: ['dateOfBirth'], message: 'date_of_birth must be a past, plausible date',
});
export type UpdateChildRequest = z.infer<typeof UpdateChildRequest>;

// 200 OK → ChildResponse (same shape as create), with archivedAt reflecting state.

// POST /v1/profiles/children/:id/archive
export interface ArchiveChildResponse {
  status: 'archived' | 'already_archived' | 'child_in_care';
  childId: string;
  archivedAt: string | null; // set only on 'archived'
}
```

### Invariants

- Edit/archive operate **only** on a child owned by `auth.uid()` (guard + RLS); a non-owner request reveals nothing and writes nothing (EDGE-1, §3).
- The same required/optional + validation rules as create apply on edit; an invalid merged result ⇒ no write (AC-1).
- **Every** field-changing edit writes a `child.updated` audit entry; sensitive-field changes carry before/after, redacted (AC-2, EDGE-3, §M+2).
- Blanking a sensitive field is an audited change, not a no-op (EDGE-4).
- Archive is **soft-delete only**: `archived_at` is set; the row is never physically deleted, so `CUSTODY_RECORDS`/`LINE_ITEMS` references still resolve (AC-3, D-1).
- Archived children are excluded from the active list and default selectable lists; still retrievable for history (AC-4).
- Archive is **refused** while an open `in_care` `CUSTODY_RECORD` exists; no `archived_at` is set (AC-5).
- **Archive and check-in serialize on the `public.children` row lock.** Archive takes
  `SELECT ... FROM public.children WHERE id=:child FOR UPDATE`, asserts no `in_care` record, then sets
  `archived_at`; the check-in path takes `FOR UPDATE` on the *same* row and asserts `archived_at IS
  NULL` before inserting. A child can therefore **never** be both `archived` and `in_care` — exactly
  one of archive / check-in wins under concurrency (AC-5, §7, §10).
- Re-archiving an archived child is idempotent — no second write, no duplicate audit (EDGE-2).
- No hard delete and no self-serve restore in v1 (D-3/Q-1; Q-2/EDGE-5).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.children` | modify | Use the `archived_at` column reserved by `us_create_child_profile`; this story activates the active → archived transition. |
| `public.audit_log` | (exists) | Writes `child.updated` and `child.archived` rows. |
| `public.custody_records` | read | Existence check for an open `in_care` record (AC-5); owned by childcare. The check is serialized against check-in via the `public.children` `FOR UPDATE` lock both paths take. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| children | archived_at | timestamptz | yes | — | already added by `us_create_child_profile`; this story writes it (active → archived). No new column needed. |
| children | updated_at | timestamptz | no | now() | bumped on every edit. |

> No new tables/columns are introduced; this story consumes the schema laid down by
> `us_create_child_profile`. `custody_records` is read-only here (owned by childcare); if it does not
> yet exist, the in-care check degrades to "no open record" — see DEP-2 / RISK-2.

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| children | (mother_id) WHERE archived_at IS NULL | partial btree | active-children list excluding archived (AC-4) — created by `us_create_child_profile`, relied on here |
| custody_records | (child_id) WHERE status = 'in_care' | partial btree | fast open-custody existence check (AC-5) — owned/created by childcare; relied on here |

### Migration steps

1. (No new DDL on `children`.) Confirm `archived_at` + the active partial index exist from `us_create_child_profile` (DEP-1).
2. Confirm the `custody_records` open-record partial index exists (childcare); if childcare hasn't shipped, the in-care check still works via a guarded `EXISTS` query — no migration owned here (DEP-2).
3. RLS already enforces own-row update on `public.children` (from `us_create_child_profile`); archive uses the same policy. — no new policy.

## Test Charter

### Happy path
- Edit one field (e.g. `preferences`) on an owned active child ⇒ row updated, `updated_at` bumped, `child.updated` audit written (EDGE-3), `200`. (AC-1)
- Edit a sensitive field (`allergies`/`medical_notes`/`photo`) ⇒ updated; `child.updated` audit carries before/after for the changed field with the sensitive values **redacted** (AC-2).
- Archive an active child with no open custody ⇒ `archived_at` set, `child.archived` audited (actor = mother), child drops out of the active list, history references still resolve, `status: archived`. (AC-3, AC-4)

### Boundary / edge cases
- Edit producing an invalid merged result (blank name / future DOB / over-limit) ⇒ `400`, no write. (AC-1)
- Blanking a previously-set `allergies` ⇒ audited change (before = set marker, after = empty marker), not a no-op. (EDGE-4)
- Non-sensitive-only edit still writes a `child.updated` entry. (EDGE-3)
- PATCH with no actual change ⇒ no row write, no audit (true no-op).
- Re-archive an already-archived child ⇒ `already_archived`, no second `archived_at`, no duplicate audit. (EDGE-2)
- Archived child is absent from the active list and default selectable lists but retrievable in a historical context. (AC-4)

### Failure modes
- Edit/archive a child **not owned** by the caller ⇒ denied (guard + RLS), nothing read or written, nothing about the other child revealed. (EDGE-1, §3)
- Archive while the child has an open `in_care` CUSTODY_RECORD ⇒ refused (`child_in_care`), no `archived_at`. (AC-5)
- Raw `allergies`/`medical_notes`/`photo_url` values **never** appear in any `child.updated` audit before/after (redaction scan). (AC-2, §M+2)
- **Archive ∥ check-in parallel-transaction race (MANDATORY, non-skippable):** with **real parallel
  transactions**, an archive of a child and a `us_child_checkin_assign` check-in of the **same** child
  run concurrently. Assert **exactly one wins** and the child is **never** left both `archived_at` set
  AND holding an `in_care` CUSTODY_RECORD:
  - if check-in wins the `children` `FOR UPDATE` lock first → archive observes the `in_care` record and
    is refused (`child_in_care`), no `archived_at` set;
  - if archive wins first → it sets `archived_at`, and the check-in (blocked on the same lock) then
    observes `archived_at IS NOT NULL` and is **rejected** (no `in_care` row inserted).
  Run both interleavings. This replaces the previously (incorrectly) omitted parallel test — the
  `FOR UPDATE` lock on `children` only serializes the two paths because check-in takes the **same**
  lock (cross-story contract with `us_child_checkin_assign`). (AC-5 / NFR-2 / §7 / §10)
- The *edit* path itself needs **no** parallel-transaction golden-race test — it is last-write-wins on
  one owned row (D-3) with no contended resource. Stated so the reviewer sees that omission is
  deliberate and is **not** the archive case above.

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase Postgres + RLS | real (local `supabase db reset`) | own-row update/archive; non-owner denial |
| childcare `custody_records` | real (or seeded fixture) | open `in_care` record blocks archive (AC-5) |
| `us_child_checkin_assign` check-in path | real (parallel transactions) | archive ∥ check-in serialize on the shared `children` `FOR UPDATE` lock; exactly one wins (AC-5) |
| Supabase Storage (`child-photos`) | real | photo replace updates `photo_url` path |
| AUDIT_LOG (shared utility) | real | `child.updated` / `child.archived` with redaction |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Child **health data** (`allergies`, `medical_notes`, `photo_url`) on edit — the §M+2 before/after trail must not leak it.
- The safety chain: archiving a child still in care would hide a live safety record (AC-5).
- Tenancy: editing/archiving another mother's child (§3).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Cross-tenant edit/archive (IDOR) | med | high | Owner-scope by `auth.uid()` + RLS own-row update; non-owner → no read/write, no leakage (EDGE-1) |
| Sensitive before/after leaking into the audit trail | med | high | Redact `allergies`/`medical_notes`/`photo_url` in `child.updated`; assert by test (AC-2, EDGE-5) |
| Archiving a child currently in care (safety) | low | high | Hard block on open `in_care` CUSTODY_RECORD; no `archived_at` set (AC-5) |
| Archive racing a concurrent check-in (child archived while in care) | med | high | Archive and check-in both take `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` → the two serialize on the same row lock; the in-care `EXISTS` (archive) and `archived_at IS NULL` (check-in) assertions run under the lock; mandatory archive ∥ check-in parallel test (AC-5, §7, §10) |
| Silent loss of a safety field (cleared allergy) untracked | low | high | Clearing is an audited before/after change, not a no-op (EDGE-4) |
| Hidden hard-delete orphaning history | low | med | Archive is soft-delete only; no delete path in v1 (D-1/D-3) |
| Stale-overwrite between mother + reception edits | low | med | Last-write-wins + dual-actor audit (D-3); optimistic concurrency deferred (carried to `us_reception_manage_child` Q-2) |

### Controls required
- Owner-scoped reads/writes (guard + RLS) on every edit/archive path.
- Audit redaction of the three sensitive fields on `child.updated`; asserted by test.
- In-care guard before archive: `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` (the
  serialization point shared with check-in) + open-custody `EXISTS` evaluated **under** that lock.
- Cooperating cross-story contract: `us_child_checkin_assign` must take the **same** `children`
  `FOR UPDATE` lock and assert `archived_at IS NULL` before inserting its custody row.
- No physical delete and no un-archive endpoint exposed in v1.

## Risks

### RISK-1 (low): Replaced-photo orphans
A photo replace leaves the prior Storage object unreferenced. Blast radius: storage cost + a stray
private object. Mitigation: the same housekeeping sweep noted in `us_create_child_profile` RISK-1.
Non-blocking.

### RISK-2 (low): In-care check depends on childcare's table existing
AC-5 reads `custody_records` (owned by childcare). If childcare hasn't shipped, the `EXISTS` check
returns false and archive proceeds. Blast radius: a window where the safety block is a no-op.
Mitigation: build order — land childcare's custody table (and the cooperating check-in
`FOR UPDATE`/`archived_at IS NULL` guard, `us_child_checkin_assign`) before enabling archive in
production; the guard is correct the moment the table and the cooperating lock exist. Note the
serialization guarantee (D-5) requires **both** the table and the check-in side's `children`
`FOR UPDATE` — a deployed `custody_records` without the cooperating check-in lock would still leave
the TOCTOU window. Flagged, non-blocking (verdict ready).

## Non-Functional Requirements
- **NFR-1**: Edit + archive endpoints p95 < 300ms (single owned-row update plus one audit insert).
- **NFR-2**: Archive and check-in must be **serialized** so a child can never be both `archived` and
  `in_care`. This is achieved by **both** transactions taking `SELECT ... FROM public.children WHERE
  id=:child FOR UPDATE` on the **same** `children` row before their respective assertions (archive:
  no open `in_care`; check-in: `archived_at IS NULL`). Locking the `children` row alone does **not**
  serialize against check-in (which inserts into `custody_records`, a different table, and does not
  touch `children`) — the guarantee holds **only** because check-in takes the same `children` lock
  (cross-story contract with `us_child_checkin_assign`). Verified by the mandatory archive ∥ check-in
  parallel test.
  > **Corrected:** the earlier claim that a `FOR UPDATE` on `children` alone made archive atomic
  > against a racing check-in was **false** (the design-critic F-1 TOCTOU finding) — a `children` row
  > lock cannot serialize a writer that only inserts into `custody_records`. The fix is the cooperating
  > lock on **both** sides, above.

## Dependencies
- **DEP-1**: `public.children` (incl. `archived_at` + active partial index), `public.audit_log`, and the `child-photos` bucket from `us_create_child_profile`.
- **DEP-2**: childcare's `custody_records` (open-record check, AC-5) — guarded `EXISTS` degrades safely if absent (RISK-2).
- **DEP-4**: **Cooperating lock contract with `us_child_checkin_assign`** — the check-in transaction
  must take `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` and assert `archived_at IS
  NULL` before inserting its custody row. The archive∥check-in serialization (D-5, NFR-2) holds only
  when both sides take this same `children` lock. Build-order: land both guards together.
- **DEP-3**: The shared audit utility with field redaction.

## Decisions Log

### D-1: Removal = soft-delete / archive (carry-through from spec D-1)
**Chosen: set `archived_at`; never physically delete**
Rationale (per human, spec D-1): `CUSTODY_RECORDS` + past `LINE_ITEMS` reference the child (§M/§7/§8);
hard delete would orphan safety + billing history. Archive hides from normal views, keeps integrity.
Considered and rejected: hard delete (breaks history); UI-filter-only (no durable, auditable removal signal).

### D-2: Edits audited with before/after, sensitive values redacted (carry-through from spec D-2)
**Chosen: before/after for the changed fields; sensitive values as redaction markers**
Rationale (per human, spec D-2): §M+2 mandates before/after for child-profile edits with sensitive
health data redacted in logs.
Considered and rejected: "profile edited" with no before/after (fails §M+2).

### D-3: Concurrency policy on edit — last-write-wins (resolves EDGE-3 boundary)
**Chosen: last-write-wins; no optimistic-concurrency token in v1**
Rationale: the edit path mutates one owned row; §M+3 names no golden race for profile edits; the §M+2
dual-actor audit already records each change and who made it. Optimistic concurrency (mother vs
reception) is carried to `us_reception_manage_child` Q-2 where the cross-actor case is sharpest.
Considered and rejected: a version/etag check now (extra surface for a non-contended single-row update).

### D-4: Right-to-erasure + self-serve restore deferred (carry-through from spec D-3 / Q-1 / Q-2)
**Chosen: archive-only; no hard delete, no un-archive endpoint in v1**
Rationale (per human): erasure interacts with Georgian data-protection retention rules and the §M+2
OPEN retention period; restore policy is undecided (EDGE-5).
Considered and rejected: shipping a delete or restore path before the data-protection decision.

### D-5: Archive ∥ check-in serialized via a cooperating `children` row lock (resolves design-critic F-1 TOCTOU)
**Chosen: both the archive transaction and the `us_child_checkin_assign` check-in transaction take
`SELECT ... FROM public.children WHERE id=:child FOR UPDATE` on the same `children` row; archive then
asserts no `in_care` record, check-in then asserts `archived_at IS NULL` — each under that lock**

Rationale: this is the "DB constraints + targeted row locks" approach. The design-critic F-1 finding
showed that locking `children` in the archive path **alone** does not serialize against check-in,
because check-in inserts into `custody_records` (a different table) and never touches `children` — a
TOCTOU window where a child is archived while a check-in concurrently makes it `in_care`. Having
**both** operations contend on the same `children` row lock closes the window: whichever acquires the
lock first commits its decision, and the other sees the committed state (an `in_care` record, or
`archived_at` set) and is rejected. A child can never be both `archived` and `in_care`.

Considered and rejected:
- **`FOR UPDATE` on `children` in the archive path only** (the original, defective design): does not
  serialize the racing check-in writer — the F-1 TOCTOU race.
- **A DB CHECK constraint/trigger forbidding `archived_at` while an `in_care` record exists** (and the
  inverse on insert): a valid alternative, but the targeted row lock is lighter, keeps the invariant in
  the two cooperating transactions already touching these rows, and avoids a cross-table trigger; the
  partial-unique custody guard already lives in `us_child_checkin_assign`, so this story adds no DDL.

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (right-to-erasure) and Q-2 (self-serve restore) are confirmed
deferred (D-4); the §M+2 retention-period OPEN is carried forward. The in-care check's dependency on
childcare's `custody_records`, and the cooperating check-in `children` `FOR UPDATE` lock (D-5/DEP-4),
are flagged as build-order items (RISK-2), not blockers.)
