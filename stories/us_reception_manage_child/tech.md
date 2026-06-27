---
story_id: us_reception_manage_child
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

# Tech Design — Reception manages a child profile at the desk

## Summary

This is the **operator (staff) variant** of create/edit/archive: a `reception_admin` manages a
child's profile **on a specific mother's behalf** at the desk. It reuses the exact field set,
validation, sensitivity handling, and soft-delete rules of `us_create_child_profile` /
`us_edit_child_profile` (AC-3) — the only differences are **authorization** and **attribution**.
Authorization: a `RolesGuard` admits `{reception_admin, admin}` only; a `mother` (managing another
mother's child) or a `nanuna` is **denied** (AC-4, EDGE-5). Because the operator acts cross-mother,
the §3 RLS own-row policy cannot apply — these endpoints run under the **service-role connection with
an explicit, server-set `mother_id`** (the target mother's id), so the operator-on-behalf path
bypasses RLS deliberately while a NestJS guard re-checks the target mother is a real
`USERS.role = mother` (the controlled service-role bypass already provisioned in
`us_create_child_profile`/`us_edit_child_profile` RLS). Attribution: the `AUDIT_LOG` actor is the
**authenticated operator** (`actor_user_id = auth.uid()` of the `reception_admin`), **never** the
mother and **never** a client-supplied id (D-1, EDGE-4, §M+2). To mitigate mis-attribution (EDGE-1)
the contract **requires an explicit `mother_id` (the confirmed target) on create** — the operator
must select + confirm the mother first; correcting a mis-attached child is itself an audited edit
(re-parenting mechanics deferred, Q-1). Sensitive fields stay redacted in the audit, and archive
keeps the same in-care block (AC-5) — including the **corrected** archive guard from
`us_edit_child_profile` (D-5): the archive transaction takes `SELECT ... FROM public.children WHERE
id=:child FOR UPDATE`, asserts no open `in_care` CUSTODY_RECORD, then sets `archived_at`, and the §7
check-in path (`us_child_checkin_assign`) takes `FOR UPDATE` on the **same** `children` row, so
archive and check-in serialize and a child can never be both `archived` and `in_care`. **No §M+3 golden
race applies** to the cross-actor *edit*; the concurrent mother-vs-reception edit (EDGE-3) is handled
by last-write-wins + the dual-actor audit trail (carry-through of `us_edit_child_profile` D-3), with
optimistic concurrency deferred as Q-2. The archive ∥ check-in race **is** real and is most likely to
trigger **here at the desk** (an operator archive racing a reception/Nanuna check-in during arrival),
so a desk-path parallel archive ∥ check-in test is mandatory (carry-through of `us_edit_child_profile`).

## Proposed Approach

- **Reuse the create/edit/archive handlers** from `us_create_child_profile` / `us_edit_child_profile`
  with two differences injected by the controller: (1) the role gate, (2) the `mother_id` and audit
  actor source. The validation DTOs, field limits, photo-to-Storage flow, redaction, and archive
  in-care block are unchanged (AC-3) — this story adds **no new field rules**.
- **Authorization (AC-4, EDGE-5).** A `RolesGuard` on the desk routes admits only
  `role ∈ {reception_admin, admin}` (from the JWT `app_metadata`). A `mother` or `nanuna` hitting
  these routes → `403`, no read/write, no mother data revealed. (`nanuna` is a *reader* of assigned
  children via childcare, never a profile writer — EDGE-5.)
- **Target-mother resolution (EDGE-1, EDGE-2).** Create **requires** an explicit `motherId` in the
  request — the mother the operator selected + confirmed at the desk. The server validates that
  `motherId` resolves to a `USERS` row with `role = 'mother'`; if no such account exists → `409
  mother_not_found` (the account must be created via identity first — OOS-3, EDGE-2; this story does
  **not** create accounts). The created `CHILDREN.mother_id` is the **target mother's** id, never the
  operator's (AC-1).
- **Service-role execution (cross-mother).** Because RLS scopes `children` to `auth.uid()`, the
  operator path runs through the **service-role DB connection** (the bypass already declared in the
  profiles RLS policy) with `mother_id` set explicitly server-side. The guard is the authorization
  boundary here, replacing RLS's own-row check; the target `mother_id` is server-set from the
  validated request, never trusted blindly for ownership beyond the role check.
- **Attribution (D-1, EDGE-4, §M+2).** Every desk create/edit/archive writes `AUDIT_LOG` with
  `actor_user_id = auth.uid()` of the **operator**, taken from the session — never the mother, never a
  client field. The audit `entity_id` is the child; `before`/`after` redact the sensitive fields
  exactly as self-service.
- **Edit / archive on behalf** reuse the `us_edit_child_profile` logic verbatim: same validation,
  same before/after redaction, same soft-delete `archived_at`, same in-care block (AC-5), same
  idempotent re-archive — only the actor differs (AC-2, AC-5). The reused archive guard is the
  **corrected** one (`us_edit_child_profile` D-5): in one transaction, `SELECT ... FROM public.children
  WHERE id=:child FOR UPDATE` → assert no open `in_care` CUSTODY_RECORD → set `archived_at`. The
  `children` `FOR UPDATE` is the serialization point shared with the §7 check-in path
  (`us_child_checkin_assign`, which takes `FOR UPDATE` on the same row and asserts `archived_at IS
  NULL`); the two operations serialize so a child is never both `archived` and `in_care`. The desk is
  the **most likely race site** (an operator archive racing a concurrent check-in during arrival), so
  this story exercises the archive ∥ check-in parallel test from the desk path.
- **Concurrent mother+reception edit (EDGE-3).** Last-write-wins; both writes audited with their
  distinct actors so the trail shows exactly who changed what (carry-through D-3). Optimistic
  concurrency is the open tech question Q-2; the UI surfaces a stale-read notice but the policy is
  not implemented in v1.
- **No new schema.** This story adds no tables/columns — it consumes
  `us_create_child_profile`/`us_edit_child_profile` schema and the existing service-role RLS bypass.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
import { CreateChildRequest, UpdateChildRequest, ChildResponse, ArchiveChildResponse }
  from '@nanuna/profiles'; // reuse self-service contracts verbatim (AC-3)

// POST /v1/profiles/children  (operator-on-behalf variant)
// Same body as self-service create PLUS the explicit, confirmed target mother:
export const CreateChildOnBehalfRequest = CreateChildRequest.extend({
  motherId: z.string().uuid(),   // the CONFIRMED target mother (EDGE-1); validated role='mother'
});
export type CreateChildOnBehalfRequest = z.infer<typeof CreateChildOnBehalfRequest>;

// PATCH /v1/profiles/children/:id  — body identical to UpdateChildRequest; :id identifies the child,
// whose mother_id is read server-side (operator does not re-supply ownership on edit).

// POST /v1/profiles/children/:id/archive  → ArchiveChildResponse (unchanged)

// Errors specific to the desk path:
export interface OperatorErrorResponse {
  status: 'forbidden'        // requester not reception_admin/admin (AC-4, EDGE-5)
        | 'mother_not_found' // target motherId has no USERS row with role='mother' (EDGE-2)
        | 'validation_error';
  message?: string;
}

// Audit actor is ALWAYS the authenticated operator — there is no actorId field in any request body.
```

### Invariants

- Only `role ∈ {reception_admin, admin}` may manage a child cross-mother; `mother`/`nanuna` are denied with no read/write (AC-4, EDGE-5, §3).
- On create, `CHILDREN.mother_id` is the **explicit confirmed target mother** — validated to be a real `USERS.role = 'mother'` — never the operator's id (AC-1, EDGE-1).
- The `AUDIT_LOG` actor is the **authenticated operator** (`auth.uid()`), never the mother and never client-supplied (D-1, EDGE-4, §M+2).
- Field rules, optionality, sensitivity, redaction, validation, and soft-delete/in-care archive rules are **identical** to self-service (AC-3, AC-5) — no drift. This includes the **corrected** archive guard (`us_edit_child_profile` D-5): archive takes `SELECT ... FROM public.children WHERE id=:child FOR UPDATE`, asserts no open `in_care` record, then sets `archived_at`; the §7 check-in path takes `FOR UPDATE` on the same `children` row, so archive ∥ check-in serialize and a child is never both `archived` and `in_care`.
- Sensitive `allergies`/`medical_notes`/`photo_url` are redacted in every desk audit entry (AC-2/AC-3, §M+2).
- This story does **not** create the mother account; a missing target account → `mother_not_found` (EDGE-2, OOS-3).
- Concurrent mother+reception edits: last-write-wins, both audited with distinct actors (EDGE-3, D-3).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.children` | (exists) | No change; reuses `us_create_child_profile`/`us_edit_child_profile` schema. |
| `public.audit_log` | (exists) | Desk create/edit/archive rows with `actor_user_id` = the operator. |
| `public.users` | read | Validate the target `mother_id` is a `role = 'mother'` account. |

### New / modified columns

_None._ This story introduces no schema changes. It relies entirely on the `children`, `audit_log`,
`child-photos` bucket, RLS policies (incl. the **service-role bypass** used for the operator path),
and the `custody_records` in-care check already established by `us_create_child_profile` and
`us_edit_child_profile`.

### Indexes

_None new._ Reuses the `children(mother_id)` and active partial index, and the `custody_records`
open-record partial index.

### Migration steps

1. (No DDL.) Confirm the profiles RLS policies include the **service-role bypass** that lets the operator path write with a server-set `mother_id` (declared in `us_create_child_profile` step 3 / `us_edit_child_profile`). — nothing to migrate.
2. (No DDL.) Confirm `public.users.role` enum includes `reception_admin` and `admin` (from identity / `us_staff_accounts`); the guard reads it from the JWT. (DEP-2)

## Test Charter

### Happy path
- `reception_admin` creates a child for a confirmed target mother ⇒ `CHILDREN.mother_id` = **target** mother's id; `child.created` audit actor = the **operator**; sensitive fields redacted; child available to §7 check-in. (AC-1)
- `reception_admin` edits a sensitive field on an existing child ⇒ updated under the same validation; `child.updated` before/after with actor = operator, sensitive redacted. (AC-2)
- `reception_admin` archives a child (no open custody) ⇒ `archived_at` set, `child.archived` actor = operator. (AC-5)

### Boundary / edge cases
- Field/optionality/sensitivity parity with self-service: name+DOB required, free-text ≤ 2000, photo to Storage path, all three sensitive fields redacted. (AC-3)
- Create with a `motherId` that resolves to a real `role='mother'` account succeeds; the operator's own id is never used as `mother_id`. (AC-1, EDGE-1)
- Re-archive an already-archived child ⇒ idempotent `already_archived`, no duplicate write/audit. (carry-through EDGE-2)
- Archive while child is `in_care` ⇒ refused, no `archived_at`, actor recorded only on the eventual successful archive. (AC-5)
- **Operator archive ∥ check-in parallel-transaction race (MANDATORY, non-skippable — desk is the
  likeliest race site):** with **real parallel transactions**, an operator archive of a child and a
  `us_child_checkin_assign` check-in of the **same** child run concurrently. Assert **exactly one wins**
  and the child is **never** both `archived_at`-set AND holding an `in_care` row — if check-in wins the
  shared `children` `FOR UPDATE` first, archive is refused (`child_in_care`); if archive wins first,
  check-in returns `child_archived`. Both interleavings. (Carry-through of the corrected
  `us_edit_child_profile` D-5 / NFR-2; §7 / §10)

### Failure modes
- A `mother` (managing another mother's child) or a `nanuna` calls a desk route ⇒ `403`, no read/write, no mother data revealed. (AC-4, EDGE-5)
- Create with a `motherId` that has no `USERS` account (or one whose role ≠ `mother`) ⇒ `mother_not_found`; no `CHILDREN` row; account must be created via identity first. (EDGE-2, OOS-3)
- A request attempting to supply an `actorId` / spoof the audit actor ⇒ ignored; the audit actor is always `auth.uid()` of the authenticated operator. (EDGE-4, §M+2)
- Sensitive values never appear in any desk audit before/after (redaction scan). (AC-3, §M+2)
- Concurrent mother + reception edits of the same child ⇒ last-write-wins; **two** audit entries with distinct actors. (EDGE-3) — exercised with two sequential edits by different actors (not a golden-race parallel-transaction test; D-3).
- **No §M+3 parallel-transaction race test required for the cross-actor *edit*** — no contended unique/sequence/shared resource; concurrency on the edit path is the cross-actor edit, covered by the dual-actor audit assertion above. Stated so the reviewer sees that omission is deliberate. **Note:** this does **not** apply to archive — the archive ∥ check-in race **is** real and has a mandatory parallel test (above), because archive and check-in contend on the shared `children` `FOR UPDATE` lock (`us_edit_child_profile` D-5).

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| identity (`public.users`, roles) | real | guard reads operator role from JWT; target `mother_id` validated as `role='mother'` |
| Supabase Postgres (service-role bypass) | real (local `supabase db reset`) | operator writes cross-mother with server-set `mother_id`; RLS bypass scoped to service role |
| childcare `custody_records` | real / seeded | in-care block on archive (AC-5) |
| `us_child_checkin_assign` check-in path | real (parallel transactions) | desk archive ∥ check-in serialize on the shared `children` `FOR UPDATE` lock; exactly one wins (desk = likeliest race site) |
| Supabase Storage (`child-photos`) | real | photo path on create/edit |
| AUDIT_LOG (shared utility) | real | actor = operator; sensitive redacted |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Child **health data** of *any* mother (the operator reads/writes cross-mother) — broadest exposure of the three stories.
- Audit **non-repudiation**: the desk trail must truthfully name the operator who acted (§M+2).
- Tenancy correctness: a child must be attached to the *right* mother (EDGE-1).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Non-operator reaching the desk path (privilege escalation) | med | high | `RolesGuard` admits only `reception_admin`/`admin`; mother/nanuna → 403, no data (AC-4, EDGE-5) |
| Audit-actor spoofing (forged "who did it") | low | high | Actor = `auth.uid()` from the session; no `actorId` field exists in any request (EDGE-4, §M+2) |
| Mis-attribution — child attached to the wrong mother | med | high | Explicit confirmed `motherId` required on create; target validated `role='mother'`; correction is an audited edit (EDGE-1; re-parent Q-1) |
| Service-role bypass over-reach (operator path reads/writes beyond intent) | low | high | Bypass used only on guarded operator routes; `mother_id` server-set from the validated request; guard is the boundary RLS would otherwise provide |
| Sensitive health data leaking into the audit trail | med | high | Same redaction as self-service on all desk audits (AC-3) |
| Operating on a non-existent mother account | low | low | `mother_not_found`; no row created (EDGE-2) |
| Desk archive racing a concurrent check-in (child archived while in care) | med | high | Reused corrected archive guard: `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` + open-`in_care` `EXISTS` under the lock; check-in takes the same `children` lock → the two serialize; mandatory desk archive ∥ check-in parallel test (`us_edit_child_profile` D-5; desk = likeliest race site) |

### Controls required
- Role gate restricting desk routes to `reception_admin`/`admin`.
- Audit actor always the authenticated operator; no client-supplied actor accepted.
- Explicit, validated target `mother_id` on create (confirmed mother); reject `role ≠ mother`.
- Service-role bypass confined to the guarded operator routes; `mother_id` server-set.
- Sensitive-field redaction in every desk audit entry, asserted by test.

## Risks

### RISK-1 (med): Mis-attribution to the wrong mother (EDGE-1)
Even with an explicit `motherId`, an operator could confirm the wrong mother at the desk. Blast
radius: a child's sensitive data attached to (and visible to) the wrong mother — a privacy + safety
incident. Mitigation: the UX confirm-before-act gate + persistent on-behalf chip; the contract
requires the confirmed `motherId`; correction is an audited edit. The actual **re-parenting**
mechanism (moving a child to the correct mother) is deferred to Q-1. Non-blocking (verdict ready).

### RISK-2 (low): Service-role bypass widens the trust boundary
The operator path trades RLS own-row enforcement for a guard + server-set `mother_id`. A guard bug
would expose cross-mother data. Blast radius: cross-tenant child data. Mitigation: keep the bypass
on the guarded operator routes only; never expose the service-role client to self-service paths;
Security stage exercises the role gate directly (this story is `sensitivity: true`).

## Non-Functional Requirements
- **NFR-1**: Desk create/edit/archive p95 < 300ms (mirrors self-service; one extra `USERS` role/target validation).
- **NFR-2**: Mother search/select is a UI concern; the write contract requires only the already-confirmed `motherId` (the server does not search).

## Dependencies
- **DEP-1**: `us_create_child_profile` + `us_edit_child_profile` schema, handlers, redaction utility, Storage bucket, and the profiles RLS **service-role bypass**.
- **DEP-2**: identity provides the `reception_admin`/`admin` roles in the JWT (`us_staff_accounts` / role-access work) so the guard can authorize; and the target mother's `USERS` account exists (OOS-3, EDGE-2).
- **DEP-3**: childcare `custody_records` for the in-care archive block, and the cooperating
  `us_child_checkin_assign` check-in `children` `FOR UPDATE` + `archived_at IS NULL` guard that
  serializes archive ∥ check-in (same as `us_edit_child_profile` DEP-2 / DEP-4 / RISK-2; inherited via
  D-6). Build-order: land the archive guard and the check-in cooperating lock together.

## Decisions Log

### D-1: Audit actor is the operator, not the mother (carry-through from spec D-1)
**Chosen: `AUDIT_LOG.actor_user_id = auth.uid()` of the `reception_admin`**
Rationale (per human, spec D-1): §M+2 requires the trail to name who actually made the change; the
operator, not the mother, is the actor on a desk-managed change — truthful, non-repudiable.
Considered and rejected: recording the mother as actor (misrepresents who acted; breaks accountability).

### D-2: Field rules / optionality / sensitivity reuse self-service (carry-through from spec D-2)
**Chosen: identical DTOs, validation, redaction, and soft-delete rules as `us_create_child_profile` / `us_edit_child_profile`**
Rationale (per human, spec D-2): §4 says reception "may create/edit on a mother's behalf" — same data,
different actor; reuse prevents drift between desk and self-service paths.
Considered and rejected: a parallel desk-only field model (drift risk).

### D-3: Cross-mother access via guarded service-role path, not an RLS hole (refines spec D-3)
**Chosen: operator routes run under the service-role connection with a server-set `mother_id`; a `RolesGuard` is the authorization boundary**
Rationale (per human, spec D-3): §3 authorizes operators to act across mothers within their duties;
RLS own-row scoping cannot express "this operator, for this confirmed mother", so the controlled
service-role bypass (already declared in profiles RLS) backs the operator path while the guard + target
validation provide the boundary.
Considered and rejected: a broad RLS policy granting operators read/write to all children (harder to
reason about; leaks beyond the confirmed mother); per-request RLS context juggling (more moving parts).

### D-4: Explicit confirmed target mother on create (resolves EDGE-1 mitigation)
**Chosen: create requires a validated `motherId` (role='mother'); no implicit/derived mother**
Rationale: mis-attribution is the sharpest risk here; requiring the confirmed mother + validating the
role makes the attach intentional and testable.
Considered and rejected: deriving the mother from a loose search result without explicit confirmation
(makes mis-attach too easy).

### D-5: Concurrent edit policy + re-parenting deferred (resolves EDGE-3 / Q-1 / Q-2)
**Chosen: last-write-wins + dual-actor audit now; optimistic concurrency (Q-2) and re-parenting (Q-1) deferred to a later iteration**
Rationale: the dual-actor §M+2 trail already records each change and its actor; a contention token is
extra surface for a non-golden-race single-row update. Re-parenting interacts with audit + ownership
semantics and is out of this story's scope. **Scope note:** this last-write-wins decision is about the
*edit* path only; it does **not** apply to **archive**, whose archive ∥ check-in serialization is a
real concurrency guarantee inherited from `us_edit_child_profile` D-6 (below).
Considered and rejected: implementing optimistic concurrency or a re-parent endpoint now (scope creep
beyond a small story).

### D-6: Inherit the corrected archive ∥ check-in cooperating-lock guard (carry-through `us_edit_child_profile` D-5)
**Chosen: the desk archive reuses the corrected `us_edit_child_profile` archive guard verbatim —
`SELECT ... FROM public.children WHERE id=:child FOR UPDATE` → assert no open `in_care` record → set
`archived_at` — serialized against the §7 check-in path, which takes `FOR UPDATE` on the same row**
Rationale: the original archive guard (a `children` lock that did not serialize a check-in inserting
into `custody_records`) was a TOCTOU race (`us_edit_child_profile` design-critic F-1); the desk is the
**most likely** place for an archive to race a check-in (both happen at reception during arrival), so
inheriting the fix and exercising it from the desk path is essential. The fix lands canonically in
`us_edit_child_profile` (and the cooperating `FOR UPDATE` + `archived_at IS NULL` assertion in
`us_child_checkin_assign`); this story consumes it unchanged and adds the desk-path parallel test.
Considered and rejected: keeping the old non-atomic guard (ships the F-1 safety defect at the desk).

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (re-parenting a mis-attached child) and Q-2 (optimistic-concurrency
vs last-write) are confirmed deferred (D-5); EDGE-2's account-creation stays with identity (OOS-3).
The dependency on identity supplying `reception_admin`/`admin` roles (DEP-2) and childcare's
`custody_records` + the cooperating check-in `children` `FOR UPDATE` guard (DEP-3, D-6) are
build-order items, not blockers. The desk archive ∥ check-in parallel test is mandatory.)
