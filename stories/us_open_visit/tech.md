---
story_id: us_open_visit
status: draft
author: tech-architect
created: 2026-06-26
services:
  - billing
sensitivity: true
verdict: ready
complexity: medium
services_modified: [billing]
services_read: [scheduling, childcare, identity]
service_description_review_needed: yes
---

# Tech Design — Open the single visit on arrival

## Summary

Opening a visit is the spine's birth event (§1, §6): `reception_admin` creates the **one** `open`
`VISITS` row a mother's day accrues to. The whole story turns on **one golden race (§M+3.2):**
two concurrent "open" requests must never produce two open visits. We enforce this **at the
database** with a **partial-unique index on `VISITS(mother_id) WHERE status = 'open'`** — not app
logic — and make re-open **idempotent**: an `INSERT … ON CONFLICT … DO NOTHING` followed by a
read-back of the live open visit, so the loser of the race (or a double-click) lands on the **same**
tab with no second row and **no spurious `visit.opened` audit event** (AC-2/AC-3/EDGE-1, D-2/D-3).
Authorization is the §3 operator spine: only `reception_admin`/`admin` may open, and the target
`mother_id` must resolve to a `USERS` row with `role = 'mother'` (AC-4, EDGE-3). The endpoint is the
canonical `POST /v1/billing/visits` already declared in the billing service doc, and a clean open
fires `billing.visit.opened`. Money sensitivity = true because this opens the tab that everything is
charged to and is an operator-authz boundary.

## Proposed Approach

- **NestJS `billing` module** exposes `POST /v1/billing/visits`. A NestJS guard reads the JWT
  `app_metadata.role` (the §3 spine) and admits only `reception_admin`/`admin`; `mother`/`nanuna`
  are rejected `403` (AC-4). The acting user id (`opened_by`) comes from the session, never the body.
- **Request body** carries only `motherId` (the mother the visit is for) — the operator id is from
  the token.
- **Mother validation:** in the same transaction, verify `motherId` resolves to a `public.users`
  row with `role = 'mother'`; otherwise reject `404 unknown_mother` with no write (AC-4, EDGE-3).
- **Idempotent open (the race-safe core):**
  1. `INSERT INTO visits (mother_id, status, opened_at, opened_by, total_gel) VALUES (…, 'open', now(), :actor, 0) ON CONFLICT ON CONSTRAINT visits_one_open_per_mother DO NOTHING RETURNING *;`
  2. If a row is returned → a **new** visit was created → write `AUDIT_LOG visit.opened`
     (before = none, after = the new visit, §M+2), emit `billing.visit.opened`, respond `201` with
     `{ created: true }`.
  3. If **no** row is returned → an open visit already existed (the conflict) → `SELECT` the live
     `open` visit for that mother and respond `200` with `{ created: false }` (the reuse path) — **no
     audit event, no event emitted** (AC-2/D-3).
  This makes the DB constraint, not an app-level "check then insert", the single source of truth for
  §M+3.2; the read-back resolves the conflict to the existing tab so the caller **never sees a 500**
  on the race (AC-3).
- **`total_gel` at open = 0** (D / Q-1 resolved: integer minor units, `0`, not NULL — see D-4); the
  total is only finalized at close (`us_close_visit`).
- **Drizzle** models the `visits` table, the partial-unique index, and the `visit_status` enum; SQL
  is emitted into `supabase/migrations/`. RLS lets a mother read **her own** visit
  (`mother_id = auth.uid()`); operators read across mothers via the service-role/operator policy (§3).
- **Out of scope handled by siblings:** posting line items (`us_post_charges`), close/settlement
  (`us_close_visit`), the wallet charge (payments). This story only creates the container.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/billing/visits  — open (or reuse) the mother's single open visit
export const OpenVisitRequest = z.object({
  motherId: z.string().uuid(),
});
export type OpenVisitRequest = z.infer<typeof OpenVisitRequest>;

// 201 when a new visit was created; 200 when an existing open visit was reused (AC-2/AC-3)
export interface OpenVisitResponse {
  visit: VisitDto;
  created: boolean; // true = newly opened (audit + event fired); false = reused existing open visit
}

export interface VisitDto {
  id: string;                 // uuid
  motherId: string;           // uuid → USERS(role=mother)
  status: 'open' | 'payment_pending' | 'settled';
  openedAt: string;           // ISO timestamp
  openedBy: string;           // uuid → operator USERS
  closedAt: string | null;
  closedBy: string | null;
  totalGel: number;           // integer minor units (tetri); 0 at open (D-4)
}

// Event published on a *new* open only (not on reuse)
export interface BillingVisitOpenedEvent {
  type: 'billing.visit.opened';
  visitId: string;
  motherId: string;
  openedBy: string;
}
```

### Invariants

- **At most one `open` `VISITS` row per `mother_id`** — guaranteed by the partial-unique index
  `visits_one_open_per_mother`, not by app logic (§M+3.2, AC-3).
- Re-opening when an open visit exists is an **idempotent no-op**: same row returned, no second row,
  no `visit.opened` audit event, no `billing.visit.opened` emission (AC-2/D-3).
- `opened_by` is always the authenticated operator from the session, never client input (§3).
- A visit may only be opened for a `USERS` row with `role = 'mother'` (AC-4/EDGE-3).
- `total_gel` is `0` at open and in **integer minor units (tetri)**, GEL; finalized only at close.
- `settled` / `payment_pending` prior visits do **not** block a fresh open (the index scopes only to
  `status = 'open'`) (EDGE-2).
- Money is GEL, VAT-inclusive, no tips — but no amount is computed here (§M+1).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.visits` | add | The spine. One `open` row per mother (partial-unique). |
| `public.audit_log` | (exists) | Created in `us_mother_signup`; this story appends `visit.opened`. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| visits | id | uuid | no | gen_random_uuid() | PK |
| visits | mother_id | uuid | no | — | FK → `public.users(id)`; the §3 tenancy spine |
| visits | status | visit_status (enum) | no | `'open'` | enum: open, payment_pending, settled |
| visits | opened_at | timestamptz | no | now() | |
| visits | opened_by | uuid | no | — | FK → `public.users(id)` (operator) |
| visits | closed_at | timestamptz | yes | — | set at close (`us_close_visit`) |
| visits | closed_by | uuid | yes | — | FK → `public.users(id)`; set at close |
| visits | total_gel | bigint | no | 0 | integer minor units (tetri); finalized at close (D-4) |
| visits | created_at | timestamptz | no | now() | |
| visits | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| visits | (mother_id) WHERE status = 'open' | **partial UNIQUE** | the §M+3.2 single-open-visit golden race (AC-3, EDGE-1) — named `visits_one_open_per_mother` |
| visits | (mother_id, status) | btree | look up a mother's open/recent visit (reuse read-back, AC-2) |

### Migration steps

1. `CREATE TYPE visit_status AS ENUM ('open','payment_pending','settled');` — reversible: `DROP TYPE`.
2. `CREATE TABLE public.visits (...)` with FKs to `public.users` — reversible: `DROP TABLE`.
3. `CREATE UNIQUE INDEX visits_one_open_per_mother ON public.visits (mother_id) WHERE status = 'open';` — reversible: `DROP INDEX`. **This is the §M+3.2 constraint.**
4. `CREATE INDEX visits_mother_status_idx ON public.visits (mother_id, status);` — reversible: `DROP INDEX`.
5. Enable RLS on `public.visits`: mother reads own (`mother_id = auth.uid()`); operator (`reception_admin`/`admin`) read+write via role policy; service role bypass. — reversible: disable RLS / drop policies.

## Test Charter

### Happy path
- Open for a mother with **no** open visit ⇒ one `visits` row created (`status='open'`, `opened_by`=operator, `total_gel=0`), `AUDIT_LOG visit.opened` written, `billing.visit.opened` emitted, response `201 created:true`. (AC-1)
- Re-open for a mother who **already** has an open visit ⇒ no second row, the existing visit returned, response `200 created:false`, **no** new audit event, **no** event emitted. (AC-2/D-3)

### Boundary / edge cases
- Prior visit in `settled` (or `payment_pending`) ⇒ a fresh `open` visit is created normally (index scopes only to `status='open'`). (EDGE-2)
- `total_gel` is `0` at open; no total computation occurs. (EDGE-4, Q-1/D-4)
- Reuse path returns a tab that may already have line items (read-back is the live row, not an empty stub). (AC-2)

### Failure modes
- Open for a `motherId` that is unknown / not `role='mother'` ⇒ `404 unknown_mother`, no `visits` row written. (AC-4, EDGE-3)
- A `mother` or `nanuna` caller ⇒ `403`, no write. (AC-4)
- **Concurrent open, same mother (the §M+3.2 golden race):** two parallel transactions both run the `INSERT … ON CONFLICT DO NOTHING`; **exactly one** row exists afterward; the loser read-back resolves to that same row (`created:false`); no 500; exactly one `visit.opened` audit event total. — **mandatory concurrency test with real parallel transactions** (EDGE-1, AC-3). See `writing-concurrency-tests`.
- Double-click (same session, two opens) ⇒ same idempotent outcome as the race: one row, one audit event. (EDGE-1)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres partial-unique index | real (local `supabase db reset`) | the constraint is the correctness boundary; tested with real parallel txns |
| identity (`public.users` role lookup) | real | mother-role validation in-process / shared DB (AC-4) |
| Event bus (`billing.visit.opened`) | stub / capture | assert emitted on new open, NOT on reuse |
| AUDIT_LOG | real | one `visit.opened` row on create; none on reuse |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- The visit spine (the tab everything is charged to); operator authorization; the `mother_id`
  tenancy binding; audit integrity.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Non-operator opens a visit (privilege escalation) | low | high | Guard on JWT `app_metadata.role`; only `reception_admin`/`admin`; RLS operator policy (AC-4) |
| Opening a visit for someone else's / a non-mother id (IDOR) | med | med | Validate target is `role='mother'`; `opened_by` from session; audit (AC-4, EDGE-3); see `scoping-tenant-queries` |
| Duplicate-open race creating two tabs (charge fragmentation) | med | high | Partial-unique index (DB-enforced), not app logic; idempotent read-back (§M+3.2, AC-3) |
| Mother reads/opens another mother's tab | low | med | RLS `mother_id = auth.uid()` for mother reads; mothers cannot open at all (AC-4) |
| Audit gap on reuse / double-open noise | low | low | Audit only on genuine create; reuse writes nothing (AC-2/D-3) |

### Controls required
- NestJS role guard (operator-only) + `opened_by` from session.
- DB partial-unique index as the single-open authority.
- RLS on `visits` (mother own-row read; operator policy).
- `AUDIT_LOG visit.opened` on create only, with before/after (§M+2).

## Risks

### RISK-1 (low): `ON CONFLICT` needs a named constraint, and partial indexes have a caveat
`INSERT … ON CONFLICT` targets a unique index inference; a **partial** unique index requires the
`WHERE status='open'` predicate to be inferable (use the `ON CONSTRAINT visits_one_open_per_mother`
form or repeat the predicate). Blast radius: the race path silently degrading to an error instead of
a clean reuse. Mitigation: pin the named constraint in the insert; the mandatory parallel-transaction
test asserts the reuse (not error) outcome.

### RISK-2 (low): Reuse read-back vs the conflicting txn's visibility
The loser's read-back must see the committed winner row. Mitigation: the conflict resolution and
read-back run after the winner commits (READ COMMITTED is sufficient because the read-back is a fresh
statement); the concurrency test asserts the loser sees exactly one row.

## Non-Functional Requirements
- **NFR-1**: Open endpoint p95 < 300ms (single insert + audit).
- **NFR-2**: The single-open invariant holds under concurrency with zero duplicate open visits.

## Dependencies
- **DEP-1**: `public.users` + `user_role` enum + `AUDIT_LOG` from `us_mother_signup` must exist.
- **DEP-2**: The event-bus seam (`billing.visit.opened`) — consumed downstream (notifications/payments later); a no-op stub is acceptable for MVP.

## Decisions Log

### D-1: Reception opens the visit explicitly (no auto-open)
**Chosen: explicit `reception_admin` open action (spec D-1, §6)**
Rationale (per locked product decision): §6 makes visit-open a deliberate desk act, keeping the spine under operator control.
Considered and rejected: auto-open on first booking/check-in — ambiguous ownership of the open visit.

### D-2: Single-open enforced by a DB partial-unique index
**Chosen: `UNIQUE (mother_id) WHERE status='open'`, not app logic (spec D-2, §M+3.2)**
Rationale (per locked product decision): §M+3.2 names this a golden race; the guarantee must live at the database.
Considered and rejected: app-level check-then-insert — loses to concurrency / double-click.

### D-3: Re-open is idempotent (insert-on-conflict + read-back)
**Chosen: `INSERT … ON CONFLICT DO NOTHING RETURNING`; if no row, read back the open visit; no audit/event on reuse (spec D-3)**
Rationale (per locked product decision): §6 — reception attaches new activity to the existing open visit; re-open returns the same tab safely.
Considered and rejected: surfacing the constraint violation as an error — punishes a benign double-click.

### D-4: `total_gel` is `0` (integer minor units), not NULL, at open
**Chosen: `total_gel bigint NOT NULL DEFAULT 0` in tetri (resolves spec Q-1)**
Rationale: a `0` total is the truthful state of an empty tab and avoids null-handling at every read; integer minor units avoid float money error (§M+1, architecture decision).
Considered and rejected: `NULL` until close — forces null-guards everywhere the tab total is shown.

## Challenges back to BA
(none — verdict: ready. Spec Q-1 resolved here as D-4; spec Q-2 — how reception identifies the
arriving mother — is a UX concern already captured in `ux.md`, non-blocking.)
