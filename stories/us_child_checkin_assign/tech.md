---
story_id: us_child_checkin_assign
status: draft
author: tech-architect
created: 2026-06-26
services:
  - childcare
sensitivity: true
verdict: ready
complexity: medium
services_modified: [childcare]
services_read: [profiles, billing, identity]
service_description_review_needed: yes
---

# Tech Design — Check-in & assign a Nanuna (ratio-capped)

## Summary

Check-in opens the `CUSTODY_RECORDS` row that is simultaneously the **safety chain of custody** and
the **childcare meter** (§1 design fact). The two golden races this story carries are enforced **at
the database, not in app code** (per locked decision D-2/D-3 and §M+3.3/§M+3.6): custody integrity
(at most one `in_care` per child) is a **partial UNIQUE index**, and the ratio cap (≤ 2 children per
Nanuna) is enforced inside a single transaction by taking a **`pg_advisory_xact_lock(nanuna_id)`**,
counting that Nanuna's `in_care` records, and inserting only when the count is `< cap`. Assignment
**auto-selects** the next under-capacity Nanuna (D-1); if the chosen Nanuna loses the race the
transaction re-tries the next candidate, and if none are under cap the check-in is blocked (AC-3).
The whole check-in runs in **one DB transaction** in the NestJS `childcare` module: validate the
mother has exactly one `open` VISIT (read from billing, EDGE-3), **lock the child's `public.children`
row with `SELECT ... FOR UPDATE` and assert `archived_at IS NULL` (reject check-in of an archived
child)**, insert the custody row, write a safety-critical `AUDIT_LOG` event, and emit the in-process
`childcare.custody.checked_in` event. That `children` `FOR UPDATE` is the **serialization point shared
with the archive path** (`us_edit_child_profile` / `us_reception_manage_child`): both archive and
check-in take `FOR UPDATE` on the **same** `children` row, so a child can never be archived while a
check-in concurrently makes it `in_care`, and a check-in can never make an archived child `in_care`.
The assigned Nanuna's read of the child's sensitive `allergies`/`medical_notes` (AC-6) is authorized
via RLS scoped to her live assignment.

Key tradeoff: the ratio cap cannot be a pure declarative constraint (it is a per-Nanuna *count*, not
a row uniqueness), so it uses the advisory-lock + count + conditional-insert pattern — designed and
**tested with real parallel transactions** (EDGE-1, non-skippable). Custody integrity is fully
declarative (the partial unique index) so even the app path cannot create a duplicate `in_care` row.

## Proposed Approach

- **NestJS `childcare` module** exposes `POST /v1/childcare/checkin`. A `RolesGuard` admits only
  `reception_admin` and `nanuna` (§3); the actor id comes from the session JWT, never the body.
- **Open-visit resolution (EDGE-3):** read the mother's `VISITS` row where `status='open'` (billing-
  owned table, read cross-service). If none, abort `409 no_open_visit` before any write — no custody
  row is created. The `mother_id` is resolved from the child's `CHILDREN.mother_id` (profiles read,
  taken from the `FOR UPDATE` locking read in step 1 — not a separate unlocked read), not from client
  input, and the resolved `mother_id` is denormalized onto the custody row for §3 scoping.
- **Check-in transaction (one DB transaction per child):**
  1. **Lock the child + reject if archived (serialization point shared with archive):**
     `SELECT id, mother_id, allergies, medical_notes, special_needs, preferences, archived_at
     FROM public.children WHERE id = :child FOR UPDATE`. This single locking read **replaces** the
     plain CHILDREN read used above for `mother_id` resolution and below for AC-6 sensitive data — it is
     now `FOR UPDATE`. Assert **`archived_at IS NULL`**; if the child is archived → abort `409
     child_archived`, **no** custody row inserted. Because the archive path
     (`us_edit_child_profile` / `us_reception_manage_child`) takes `FOR UPDATE` on this **same**
     `children` row before it sets `archived_at` and checks for an open `in_care` record, the two
     operations **serialize on this lock**: archive cannot commit between this read and the insert
     below, and a check-in cannot make an already-archived child `in_care`. This is the fix for the
     archive-while-in-care TOCTOU race (`us_edit_child_profile` design-critic F-1).
  2. `INSERT` intent guarded by the **partial unique index** `uniq_custody_in_care_per_child` — if a
     concurrent `in_care` row exists for the child, the insert raises a unique violation → mapped to
     `409 already_in_care` (AC-4 / EDGE-2). The DB is authoritative; no app-level pre-count is relied on.
  3. **Auto-assign under the cap (AC-2/AC-3/§M+3.6):** select candidate active `nanuna`s ordered by
     the tie-break rule (D-4: fewest current `in_care`, then longest-idle). For the first candidate,
     `pg_advisory_xact_lock(<nanuna_id>)` (serializes all assignments to that Nanuna for the txn),
     `COUNT(*)` her `in_care` records; if `< cap` set `nanuna_id` and proceed; else release/advance to
     the next candidate. If no candidate is under cap → roll back, return `409 ratio_cap_reached`
     (AC-3 / EDGE-4) with **no row created**. (The ratio-cap advisory lock is **in addition to** the
     `children` `FOR UPDATE` from step 1 — the two locks serve different invariants and both apply.)
  4. Persist the custody row `{child_id, mother_id, visit_id, nanuna_id, check_in_at=now(),
     status='in_care'}`.
  5. Write `AUDIT_LOG` `childcare.custody.checked_in` (actor, child, nanuna, when — §M+2, safety-critical).
  6. Emit in-process `childcare.custody.checked_in` (consumed today only for observability; no billing
     line item at check-in — metering is at release, OOS-2).
- **Multiple children (AC-5):** each child is its own transaction/custody row; a partial block of one
  child does not roll back the others (the API accepts a set and returns a per-child result array).
- **AC-6 sensitive-data read:** the assigned Nanuna reads `CHILDREN.allergies/medical_notes/
  special_needs/preferences` via a profiles read scoped by RLS to a child she currently holds
  `in_care` (the same scoping `us_nanuna_dashboard` formalizes).
- **Drizzle** models `CUSTODY_RECORDS`, the `custody_status` enum, and the partial unique index;
  SQL emitted into `supabase/migrations/`. The ratio-cap config value lives in a settings constant
  (Q-1: env `CHILDCARE_RATIO_CAP`, default `2`).

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/childcare/checkin — check in one or more of a mother's present children
export const CheckinRequest = z.object({
  childIds: z.array(z.string().uuid()).min(1), // resolves mother_id + open visit server-side
});
export type CheckinRequest = z.infer<typeof CheckinRequest>;

// Per-child outcome; AC-5 — children resolve independently
export type CheckinChildResult =
  | { childId: string; status: 'checked_in'; custodyId: string; nanunaId: string; checkInAt: string }
  | { childId: string; status: 'already_in_care' }      // AC-4 / EDGE-2
  | { childId: string; status: 'ratio_cap_reached' }     // AC-3 / EDGE-1 loser / EDGE-4
  | { childId: string; status: 'child_archived' };       // archived child rejected (children FOR UPDATE + archived_at IS NULL)

export interface CheckinResponse {
  visitId: string;
  results: CheckinChildResult[];
}

// Custody record read model
export interface CustodyRecord {
  id: string;
  childId: string;
  motherId: string;       // denorm for §3 scoping
  visitId: string;
  nanunaId: string;
  checkInAt: string;
  checkOutAt: string | null;
  status: 'in_care' | 'released';
  meteredMinutes: number | null;   // set at release (us_childcare_metering)
  billedGel: number | null;
}
```

### Invariants

- **At most one `in_care` `CUSTODY_RECORDS` per `child_id`** — enforced by a partial unique index, not app code (§M+3.3, AC-4, EDGE-2).
- **A Nanuna never holds more than `cap` (=2) `in_care` children** — enforced by advisory-lock + count + conditional insert in one transaction (§M+3.6, AC-3, EDGE-1).
- A custody row is always created against the mother's single `open` VISIT; check-in is refused if none exists (§6, EDGE-3). No orphaned `in_care` row is ever left on failure (all-or-nothing transaction, EDGE-4).
- **Check-in of an archived child is rejected.** The transaction takes `SELECT ... FROM
  public.children WHERE id=:child FOR UPDATE` and asserts `archived_at IS NULL` before inserting; an
  archived child → `409 child_archived`, no custody row.
- **Check-in and archive serialize on the same `public.children` row lock.** Both this transaction and
  the archive transaction (`us_edit_child_profile` / `us_reception_manage_child`) take `FOR UPDATE` on
  the same `children` row. Consequence: a child can never be both `archived` and `in_care` — exactly
  one of check-in / archive wins under concurrency (fixes the `us_edit_child_profile` F-1 TOCTOU race).
  This `children` lock is **in addition to** the ratio-cap `pg_advisory_xact_lock(nanuna_id)`.
- `mother_id` and `visit_id` are server-resolved (from `CHILDREN`/`VISITS`), never client input (§3).
- Every check-in and assignment writes a safety-critical `AUDIT_LOG` entry (§M+2).
- Assignment **auto-selects**; reception never picks the caregiver (D-1).
- The assigned Nanuna may read the child's sensitive data only while she holds it `in_care` (AC-6, §4).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.custody_records` | add | Childcare meter + safety chain (§M). First story to create it. |
| `public.children` | (read) | profiles-owned; read-only here (mother_id, allergies, etc.). |
| `public.visits` | (read) | billing-owned; read the mother's `open` visit. |
| `public.audit_log` | (write) | shared cross-cutting (§M+2); created by `us_mother_signup`. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| custody_records | id | uuid | no | gen_random_uuid() | PK |
| custody_records | child_id | uuid | no | — | FK → children.id |
| custody_records | mother_id | uuid | no | — | FK → users.id; denorm for §3 scoping |
| custody_records | visit_id | uuid | no | — | FK → visits.id (the mother's open visit) |
| custody_records | nanuna_id | uuid | no | — | FK → users.id (role nanuna) |
| custody_records | check_in_at | timestamptz | no | now() | authoritative meter start (§8) |
| custody_records | check_out_at | timestamptz | yes | — | null while in care; set at release |
| custody_records | status | custody_status (enum) | no | `'in_care'` | enum: in_care, released |
| custody_records | metered_minutes | integer | yes | — | set once at release (us_childcare_metering) |
| custody_records | billed_gel | numeric(10,2) | yes | — | set once at release; currency GEL |
| custody_records | created_at | timestamptz | no | now() | |
| custody_records | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| custody_records | child_id WHERE status='in_care' | **partial UNIQUE** | one `in_care` per child (§M+3.3, AC-4/EDGE-2) — the golden-race guard |
| custody_records | (nanuna_id) WHERE status='in_care' | btree | fast ratio-cap count under the advisory lock (§M+3.6) |
| custody_records | (visit_id) | btree | "any child still in_care on this visit?" for close-block (§10, us_close_visit) |
| custody_records | (mother_id) | btree | §3 scoping queries |

### Migration steps

1. `CREATE TYPE custody_status AS ENUM ('in_care','released');` — reversible: `DROP TYPE`.
2. `CREATE TABLE public.custody_records (...)` with the FKs above — reversible: `DROP TABLE`.
3. `CREATE UNIQUE INDEX uniq_custody_in_care_per_child ON custody_records (child_id) WHERE status='in_care';` — reversible: `DROP INDEX`. (The §M+3.3 declarative guard.)
4. `CREATE INDEX idx_custody_in_care_per_nanuna ON custody_records (nanuna_id) WHERE status='in_care';` — reversible: `DROP INDEX`.
5. `CREATE INDEX idx_custody_visit ON custody_records (visit_id);` + `idx_custody_mother ON custody_records (mother_id);` — reversible: `DROP INDEX`.
6. Enable RLS on `custody_records`: `nanuna` may `SELECT` only rows where `nanuna_id = auth.uid() AND status='in_care'`; `reception_admin`/`admin` operator-scope; service role bypass for writes. — reversible: disable RLS / drop policies.

## Test Charter

### Happy path
- Check-in a child whose mother has one `open` visit ⇒ `custody_records` row `status='in_care'`, `check_in_at` set, `visit_id` = the open visit, a Nanuna auto-assigned, `AUDIT_LOG childcare.custody.checked_in` written, event emitted. (AC-1, AC-2)
- Two children of one mother checked in with capacity available ⇒ two independent `in_care` rows on the same visit, each with its own assignment. (AC-5)
- The assigned Nanuna reads the checked-in child's `allergies`/`medical_notes`/`special_needs`/`preferences`. (AC-6)

### Boundary / edge cases
- Nanuna with exactly 1 `in_care` child can take a 2nd (count `1 < 2`); a 3rd is blocked (count `2`, not `< 2`). (AC-3 boundary)
- Auto-assign skips an at-cap Nanuna and selects the next under-cap candidate per the D-4 tie-break. (AC-2)
- Multiple children where capacity covers some but not all ⇒ per-child result array: some `checked_in`, some `ratio_cap_reached`, no rollback of the successful ones. (AC-5, DL-2)

### Failure modes
- **EDGE-1 ratio-cap race (MANDATORY, non-skippable):** two concurrent check-ins both targeting a Nanuna with one slot left, **real parallel transactions** — exactly one succeeds onto that Nanuna; the other is re-routed to another under-cap Nanuna or blocked (AC-3). Assert the Nanuna never exceeds `cap` rows. (§M+3.6)
- **EDGE-2 double check-in of the same child (MANDATORY, non-skippable):** two concurrent check-ins for the **same** child, **real parallel transactions** — the partial unique index permits exactly one `in_care` row; the loser gets `already_in_care`. (§M+3.3, AC-4)
- **Check-in of an archived child is rejected:** a child with `archived_at IS NOT NULL` ⇒ `409
  child_archived`, no custody row inserted (the step-1 `children` `FOR UPDATE` + `archived_at IS NULL`
  assertion). (§7 / safety)
- **Archive ∥ check-in parallel-transaction race (MANDATORY, non-skippable):** with **real parallel
  transactions**, a check-in of a child and an archive of the **same** child (the
  `us_edit_child_profile` / `us_reception_manage_child` archive path) run concurrently. Assert
  **exactly one wins** and the child is **never** left both `archived_at` set AND holding an `in_care`
  row: if check-in wins the `children` `FOR UPDATE` first, archive then observes the `in_care` record
  and is refused; if archive wins first, check-in then observes `archived_at IS NOT NULL` and returns
  `child_archived`. Both interleavings. This is the same race charted in `us_edit_child_profile` — the
  two `children` `FOR UPDATE` locks are what make it serialize; covered here from the check-in side.
  (AC-5 of `us_edit_child_profile` / §7 / §10)
- **EDGE-4 no caregiver available:** no active `nanuna`, or all at cap ⇒ `409 ratio_cap_reached`, no orphaned `in_care` row. (AC-3)
- `mother_id`/`visit_id` are never taken from the request body (attempt to spoof is ignored — resolved server-side). (§3)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres (partial unique + advisory lock) | real (local `supabase db reset`) | golden-race tests run against real PG with parallel connections |
| profiles (`CHILDREN`) | real read (`FOR UPDATE`) | resolve `mother_id`, read sensitive data for AC-6, assert `archived_at IS NULL`; this lock is the serialization point shared with the archive path |
| `us_edit_child_profile` / `us_reception_manage_child` archive path | real (parallel transactions) | archive ∥ check-in serialize on the shared `children` `FOR UPDATE`; exactly one wins; child never both archived and `in_care` |
| billing (`VISITS`) | real read | resolve the mother's `open` visit (EDGE-3) |
| AUDIT_LOG | real | assert a `checked_in` event per check-in (§M+2) |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Sensitive child health data (`allergies`, `medical_notes`, `special_needs`, `photo_url`) — §4.
- The custody chain of custody itself (a safety record); the `nanuna_id` assignment.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A Nanuna reads a child not assigned to her (sensitive-data leak / IDOR) | med | high | RLS: `nanuna` sees only her `in_care` rows; child data read scoped to a held assignment (AC-6) |
| Ratio-cap bypass under concurrency (unsafe care) | med | high | Advisory-lock + count + conditional insert; **parallel-transaction test** (§M+3.6, EDGE-1) |
| Duplicate `in_care` row for a child (corrupt chain of custody) | med | high | Partial unique index (declarative, §M+3.3, EDGE-2) |
| Check-in racing a concurrent archive (child both archived and in care) | med | high | `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` + `archived_at IS NULL` assertion before insert; archive takes the same `children` lock → the two serialize; mandatory archive ∥ check-in parallel test (fixes `us_edit_child_profile` F-1) |
| Spoofed `mother_id`/`visit_id`/`nanuna_id` in the request | low | high | All server-resolved from CHILDREN/VISITS + session; never from body (§3) |
| Check-in onto another mother's visit | low | high | `visit_id` resolved from the child's `mother_id`, not client input |
| Audit gap on a safety event | low | high | Audit write is inside the same transaction as the insert (§M+2) |

### Controls required
- RLS on `custody_records` (Nanuna own-assignment reads; operator scope; service-role writes).
- Server-side resolution of `mother_id`/`visit_id`; reject body-supplied tenancy fields.
- Audit every check-in + assignment in-transaction (§M+2).
- Golden-race coverage is a hard gate (EDGE-1, EDGE-2 non-skippable).

## Risks

### RISK-1 (med): Ratio cap is procedural, not declarative
The cap is a per-Nanuna count, so it cannot be a single column/unique constraint; it relies on the
advisory-lock + count + conditional-insert pattern. Blast radius: child safety (over-assignment).
Mitigation: serialize per-Nanuna with `pg_advisory_xact_lock`; mandatory parallel-transaction test
(EDGE-1); keep the count query covered by the partial index. Considered a declarative alternative
(a `nanuna_slot` table with two fixed slot rows per Nanuna + unique slot) — heavier and rigid for a
configurable cap; deferred (D-2 / Q-1).

### RISK-2 (low): Advisory-lock key space
`pg_advisory_xact_lock` takes a bigint; `nanuna_id` is a uuid. Mitigation: hash the uuid to bigint
(`hashtextextended(nanuna_id::text, 0)`) consistently across all assignment paths so the same Nanuna
always maps to the same lock key. Documented for build.

## Non-Functional Requirements
- **NFR-1**: Check-in p95 < 400ms per child (single transaction; one advisory lock + one insert).
- **NFR-2**: Under concurrent load the per-Nanuna in_care count is never observed > cap (invariant, not just latency).

## Dependencies
- **DEP-1**: `us_mother_signup` migrations (`users`, `audit_log`, `user_role` enum) applied first.
- **DEP-2**: profiles `CHILDREN` table and billing `VISITS` table exist (read dependencies); for the open-visit read, billing's visit-open (§6) must be in place.
- **DEP-3**: At least one active `nanuna` user must exist for a successful check-in (else AC-3/EDGE-4).
- **DEP-4**: profiles `CHILDREN` carries the `archived_at` column (from `us_create_child_profile`); the
  check-in `FOR UPDATE` + `archived_at IS NULL` assertion (D-6) and the archive path's matching
  `children` `FOR UPDATE` (`us_edit_child_profile` D-5/DEP-4) together serialize archive ∥ check-in.
  Build-order: land both guards together.

## Decisions Log

### D-1: Automatic Nanuna assignment
**Chosen: system auto-selects the next under-capacity Nanuna** (spec D-1).
Rationale (per locked decision + §7): no desk friction, no human error against the cap.
Considered and rejected: manual reception pick (friction, cap risk).

### D-2: Ratio cap enforced at the DB under concurrency
**Chosen: advisory-lock(`nanuna_id`) + count + conditional insert in one transaction** (spec D-2, §M+3.6).
Rationale (per locked decision): the cap is a per-Nanuna count, not row-uniqueness; serializing per
Nanuna makes two simultaneous assignments safe. Considered and rejected: app-level counting only
(loses the race); fixed slot-rows table (rigid for a configurable cap — see RISK-1).

### D-3: One `in_care` per child via partial unique index
**Chosen: partial UNIQUE index on `(child_id) WHERE status='in_care'`** (spec D-3, §M+3.3).
Rationale (per locked decision): fully declarative; even the app path cannot create a duplicate.

### D-4: Auto-assignment tie-break
**Chosen: fewest current `in_care`, then longest-idle** (resolves spec Q-2).
Rationale: load-balances care and is deterministic for tests; AC-2 only requires *an* under-cap caregiver, so this is a tech choice. Considered: round-robin (needs extra state).

### D-5: Ratio-cap config home
**Chosen: env `CHILDCARE_RATIO_CAP` (default 2)** (resolves spec Q-1).
Rationale: §7 calls the cap configurable; an env value avoids a settings table in v1 and is read at assignment time so copy/limit stay in sync.

### D-6: Check-in takes `children` `FOR UPDATE` + asserts `archived_at IS NULL` (cooperating lock with archive)
**Chosen: the check-in transaction's CHILDREN read is `SELECT ... FROM public.children WHERE id=:child
FOR UPDATE`, asserting `archived_at IS NULL` before inserting the custody row**
Rationale: this is the check-in half of the fix for the `us_edit_child_profile` design-critic F-1
TOCTOU race (archive-while-in-care). The archive path locks the `children` row, but check-in inserts
into `custody_records` (a different table) and originally never touched `children`, so the archive's
lock could not serialize a racing check-in. Making check-in take `FOR UPDATE` on the **same**
`children` row — the row the archive path also locks — serializes the two operations: a child can never
be both `archived` and `in_care`, and a check-in cannot make an already-archived child `in_care`. This
`children` lock is **in addition to** the ratio-cap `pg_advisory_xact_lock(nanuna_id)` (D-2); the two
locks guard different invariants and both apply.
Considered and rejected: relying on the archive path's lock alone (does not serialize an inserting
writer — the F-1 race); a cross-table trigger forbidding the conflicting states (heavier; the targeted
row lock lives in the two transactions already touching these rows).

## Challenges back to BA
(none — verdict: ready. Spec Q-1 and Q-2 resolved here as D-5/D-4. The ratio-cap and custody-integrity
parallel-transaction tests are mandatory and non-skippable; the archive ∥ check-in parallel test (D-6,
the check-in side of the `us_edit_child_profile` F-1 fix) is likewise mandatory.)
