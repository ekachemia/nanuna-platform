---
story_id: us_close_visit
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

# Tech Design — Close visit & finalize the tab

## Summary

Close + mark-paid drive the spine through `open → closed → settled` (§10). **Close**:
`reception_admin` finalizes the tab by summing every non-voided `LINE_ITEMS` row into a VAT-inclusive
`VISITS.total_gel` (GEL, integer minor units, no separate VAT line — §M+1), moves the visit to
`closed`, and emits **`billing.visit.closed`** (unchanged) — but **billing never moves money** (D-1).
**Mark-paid (desk)** is the MVP settlement: an action on a `closed` visit — available to **both the
mother for her own visit** (`visit.mother_id = auth.uid()`) **and a `reception_admin`/`admin` for any
visit** — that records `payment_method='desk'` + `settled_by` + `settled_at`, moves the visit `closed → settled`, and
emits **`billing.visit.settled`** (the event the receipt fires on). The full itemized VAT-inclusive
tab is still **calculated** in-app; only the money movement is out-of-app (the mother pays at the desk
on the venue terminal). Two hard rules drive close: **(1) the §10 safety gate — close is blocked while
any `CUSTODY_RECORD` on the visit is `in_care`** (we query childcare in the same transaction and
reject naming the children still in care, AC-3/EDGE-1, cross-ref
`us_childcare_metering`/`us_child_release`); and **(2) idempotent transitions** — `open → closed` and
`closed → settled` are atomic conditional updates so concurrent calls transition and emit **once**
(AC-5/EDGE-2). Wave 2's `us_settle_visit` replaces the desk mark-paid with wallet auto-charge
(`payment_method='wallet'`) but emits the **same** `billing.visit.settled` on the **same**
`closed → settled` transition with a **visit-derived idempotency key** (§M+3.4). Money sensitivity =
true: this is the money-finalization + settlement act and the safety gate.

## Proposed Approach

- **NestJS `billing` module** exposes two endpoints with **different authz**:
  - `POST /v1/billing/visits/:id/close` — finalize the tab, `open → closed`. **Operator-only**
    (`reception_admin`/`admin`) (§3, AC-5).
  - `POST /v1/billing/visits/:id/mark-paid` — record desk payment, `closed → settled` (MVP settlement).
    **Both the mother (only for her own visit, `visit.mother_id = auth.uid()`) and a
    `reception_admin`/`admin` (any visit)** may call it (§3). A mother attempting mark-paid on another
    mother's visit ⇒ `403` (RLS own-row + a service-layer ownership re-check).
  `closed_by` / `settled_by` come from the session — `settled_by` records whoever marked it paid
  (the mother herself or the operator).
- **Close runs in one DB transaction:**
  1. **Lock + state check:** `SELECT … FROM visits WHERE id=:id FOR UPDATE`. If the visit is not
     `status='open'` (already `closed`/`settled`), return an **idempotent no-op** (AC-5,
     EDGE-5): no re-sum, no second event, no second audit event — respond with the current
     state.
  2. **Safety gate (§10, AC-3):** query childcare — `SELECT child_id … FROM custody_records WHERE
     visit_id=:id AND status='in_care'`. If **any** row exists, **roll back / reject** with
     `409 children_in_care` listing the named children (joined via profiles); the visit stays `open`,
     no total, no event, **no `visit.closed` audit event** (EDGE-1, D-2). This is a hard block —
     there is no "close anyway" (UX-D2).
  3. **Finalize total:** `total = SUM(amount_gel) FROM line_items WHERE visit_id=:id AND voided_at IS
     NULL` (voided items excluded — AC-1/EDGE-3; `0` when there are none — AC-4). Amounts are integer
     minor units (tetri); VAT-inclusive; no tip line (§M+1, D-3).
  4. **Mark closed:** conditional update `UPDATE visits SET status='closed', total_gel=:total,
     closed_at=now(), closed_by=:actor WHERE id=:id AND status='open'`. The `AND status='open'`
     predicate is the concurrency guard: the loser of a concurrent close updates **0 rows** and falls
     to the no-op path (EDGE-2).
  5. **Audit:** write `AUDIT_LOG visit.closed` with before (open, prior total) / after (closed,
     finalized total) (§M+2, AC-1; zero total recorded for AC-4).
  6. **Emit `billing.visit.closed`** with `{ visit_id, mother_id, total_gel, idempotency_key }`,
     `idempotency_key = visit:<id>:close` (unchanged event; consumed by payments in Wave 2).
- **Mark-paid (desk) runs in one DB transaction (MVP settlement, AC-2):**
  1. **Lock + state check:** `SELECT … FROM visits WHERE id=:id FOR UPDATE`. The visit **must be
     `status='closed'`**. If it is already `settled`, return an **idempotent no-op** (re-marking a
     settled visit changes nothing, emits no second event — AC-5, EDGE-6). If it is still `open`,
     **reject** with `409 visit_not_closed` (cannot settle an unclosed visit — INV, EDGE-7); the §10
     in-care gate is enforced indirectly because settle requires `closed`, and close already blocked
     on in-care children.
  2. **Record desk payment:** conditional update `UPDATE visits SET status='settled',
     payment_method='desk', settled_at=now(), settled_by=:actor WHERE id=:id AND status='closed'`. The
     `AND status='closed'` predicate is the concurrency guard: the loser of a concurrent mark-paid
     updates **0 rows** and falls to the no-op path (EDGE-2).
  3. **Audit:** write `AUDIT_LOG visit.settled` with before (closed, `payment_method=null`) / after
     (settled, `payment_method='desk'`, `settled_by`/`settled_at`) (§M+2, AC-2).
  4. **Emit `billing.visit.settled`** with `{ visit_id, mother_id, total_gel, payment_method,
     idempotency_key }`, where `idempotency_key = visit:<id>:settle` (visit-derived so the settlement
     event — and the wallet charge it drives in Wave 2 — is exactly-once under retries, §M+3.4). This
     is the event the settlement receipt (`us_receipt_email`) fires on.
- **MVP vs Wave 2 (D-4):** in MVP, `settled` is reached **only** via desk mark-paid
  (`payment_method='desk'`); the mother pays in person. **Wave 2** (`us_settle_visit`) replaces the
  desk mark-paid with an exactly-once wallet auto-charge that, on success, performs the **same**
  `closed → settled` transition (`payment_method='wallet'`) and emits the **same**
  `billing.visit.settled`. The desk mark-paid remains as a Wave-2 fallback; `payment_pending` is
  **reserved** for the Wave-2 "auto-charge failed, awaiting manual resolution" sub-state (not used in
  MVP).
- **Drizzle:** close/mark-paid are mostly data/state transitions, but this story **adds three columns
  to `visits`** (`payment_method`, `settled_at`, `settled_by`) and extends the `visit_status` enum to
  include `closed` (see Schema Changes). `line_items` is created in `us_post_charges`; the cross-service
  read of `custody_records` is owned by childcare; the settlement key is computed, not stored.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/billing/visits/:id/close  — finalize the tab (open → closed)
// (no request body beyond the path id; actor from session)

export interface CloseVisitResponse {
  visit: VisitDto;            // status now 'closed'; total finalized
  totalGel: number;           // integer minor units (tetri); sum of non-voided line items
  closed: boolean;            // true on a real close; false on an idempotent no-op
}

// 409 when blocked by the safety gate (AC-3)
export interface ChildrenInCareError {
  error: 'children_in_care';
  children: Array<{ childId: string; name: string; nanunaId: string | null }>;
}

// POST /v1/billing/visits/:id/mark-paid  — record desk payment (closed → settled), MVP settlement
// Callers: the mother for HER OWN visit (visit.mother_id = auth.uid()) OR reception_admin/admin (any visit).
// (no request body beyond the path id; actor — the mother or the operator — from session → settled_by)

export interface MarkVisitPaidResponse {
  visit: VisitDto;            // status now 'settled'; payment_method='desk', settled_by/settled_at set
  totalGel: number;           // integer minor units (tetri); the paid total
  settled: boolean;           // true on a real settle; false on an idempotent no-op (already settled)
}

// 409 when mark-paid is attempted on a visit that is not yet 'closed' (still 'open')
export interface VisitNotClosedError {
  error: 'visit_not_closed';
  currentStatus: 'open';
}

// Event published on a real close (consumed by payments in Wave 2)
export interface BillingVisitClosedEvent {
  type: 'billing.visit.closed';
  visitId: string;
  motherId: string;
  totalGel: number;           // tetri, VAT-inclusive
  idempotencyKey: string;     // `visit:<visitId>:close`
}

// Event published on a real settle (MVP: desk mark-paid; Wave 2: wallet auto-charge — SAME event).
// This is the event the settlement receipt (us_receipt_email) fires on.
export interface BillingVisitSettledEvent {
  type: 'billing.visit.settled';
  visitId: string;
  motherId: string;
  totalGel: number;           // tetri, VAT-inclusive
  paymentMethod: 'desk' | 'wallet';   // 'desk' in MVP; 'wallet' in Wave 2 (same event, same transition)
  idempotencyKey: string;     // `visit:<visitId>:settle` — exactly-once key (§M+3.4)
}
```

### Invariants

- **Visit lifecycle is `open → closed → settled`** (§10). Close performs `open → closed`; mark-paid
  performs `closed → settled`. No path skips `closed`.
- `VISITS.total_gel` at close = `SUM(amount_gel)` over `line_items WHERE voided_at IS NULL` —
  voided items excluded (AC-1/EDGE-3); `0` when none (AC-4). Integer minor units (tetri),
  VAT-inclusive, no tip line (§M+1).
- **Close is blocked while any `CUSTODY_RECORD.status='in_care'` on the visit** — a hard reject, no
  override, visit stays `open`, no total, no event, no audit (§10, AC-3, EDGE-1, D-2).
- **Cannot settle an unclosed visit** — mark-paid requires `status='closed'`; an `open` visit is
  rejected `409 visit_not_closed` (EDGE-7). The §10 in-care gate is enforced **indirectly** on the
  settle path: settle requires `closed`, and close already blocked while any child was in care.
- Close is **idempotent**: only an `open` visit transitions; re-close on `closed`/`settled` is a
  no-op (no re-sum, no second event, no duplicate audit) (AC-5/EDGE-5).
- **Mark-paid is idempotent**: re-marking a `settled` visit is a no-op — no second
  `billing.visit.settled`, no duplicate audit (AC-5/EDGE-6).
- Concurrent closes / concurrent mark-paids transition + emit **exactly once** (conditional
  `WHERE status='open'` / `WHERE status='closed'` updates + visit-derived idempotency keys)
  (EDGE-2, §M+3.4).
- On settle, `VISITS.payment_method='desk'` (MVP), `settled_by` = **whoever marked it paid** — the
  mother herself (for her own visit) or the operator — taken from the session, `settled_at` = now.
  `billing.visit.settled` is emitted once with the visit-derived `idempotency_key = visit:<id>:settle`.
- Billing **finalizes** the total (close) and **records desk payment** (mark-paid); it **never
  charges** the wallet in MVP (D-1). Wave 2's wallet auto-charge (`us_settle_visit`) performs the same
  `closed → settled` transition and emits the same `billing.visit.settled` (`payment_method='wallet'`).
- **Close is operator-only** — only `reception_admin`/`admin` may close (§3, AC-5); `closed_by` is the
  authenticated operator.
- **Mark-paid is authorized for the mother on her own visit OR an operator on any visit** — a mother may
  mark-paid a visit where `visit.mother_id = auth.uid()`; `reception_admin`/`admin` may mark-paid any
  visit; a mother on another mother's visit ⇒ `403` (RLS own-row + service-layer ownership re-check, §3).
  `settled_by` records whichever of them performed it.

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.visits` | **modify (structural + data)** | **adds** `payment_method`, `settled_at`, `settled_by`; **extends** the `visit_status` enum to include `closed`. Sets `status`/`total_gel`/`closed_at`/`closed_by` at close and `status`/`payment_method`/`settled_at`/`settled_by` at mark-paid. |
| `public.line_items` | read | summed for the total; created in `us_post_charges`. |
| `public.custody_records` | read (cross-service) | the safety-gate query; owned by childcare. |
| `public.audit_log` | append | `visit.closed` (close) + `visit.settled` (mark-paid), each with before/after. |

### New / modified columns

| Table | Column | Type | Notes |
|---|---|---|---|
| `public.visits` | `payment_method` | `text` / enum `{ 'desk', 'wallet' }`, **nullable** | null until settled; `'desk'` in MVP (desk mark-paid), `'wallet'` in Wave 2 (wallet auto-charge). |
| `public.visits` | `settled_at` | `timestamptz null` | set at mark-paid (the `closed → settled` transition). |
| `public.visits` | `settled_by` | `uuid null` → `public.users` | whoever marked the visit paid — the **mother** (own visit) or an **operator** (MVP); null until settled. FK to USERS. |

**`visit_status` enum** is now `open | closed | settled` (the canonical §10 lifecycle).
`payment_pending` is **reserved for Wave 2** (auto-charge-failed sub-state) and is **not used in MVP**
— it may be added to the enum now (reserved) or in Wave 2; either way no MVP code path sets it. Money
columns stay **integer minor units (tetri)**, VAT-inclusive (§M+1, D-3).

> **Schema-source note:** `us_open_visit` created `visits` with the old enum
> (`open | payment_pending | settled`). This story's migration **(a)** adds the `closed` enum value,
> **(b)** adds the three settlement columns, and **(c)** is the canonical owner of the
> `payment_method`/`settled_*` columns. If `us_open_visit` already shipped, this is an additive
> `ALTER TYPE … ADD VALUE 'closed'` + `ALTER TABLE … ADD COLUMN` migration (forward-only, no data loss).

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| line_items | (visit_id) WHERE voided_at IS NULL | partial btree | fast non-voided sum at close (AC-1) — created/owned in `us_post_charges`; relied on here |
| custody_records | (visit_id, status) | btree | the in-care safety-gate lookup (AC-3) — owned by childcare; relied on here |

### Migration steps
This story **owns one additive migration** on `public.visits` (via Drizzle → `supabase/migrations/`):
1. `ALTER TYPE visit_status ADD VALUE IF NOT EXISTS 'closed';` (extend the enum to the §10 lifecycle).
2. `ALTER TABLE public.visits ADD COLUMN payment_method text NULL CHECK (payment_method IN ('desk','wallet'));`
   (or a dedicated `payment_method` enum) — null until settled.
3. `ALTER TABLE public.visits ADD COLUMN settled_at timestamptz NULL;`
4. `ALTER TABLE public.visits ADD COLUMN settled_by uuid NULL REFERENCES public.users(id);`

All four are additive and forward-only (no data loss; reversible by dropping the columns / leaving the
enum value unused). The story otherwise consumes tables created by `us_open_visit`, `us_post_charges`,
and childcare. If the non-voided partial index on `line_items` is not yet present, it is added in
`us_post_charges`; this story documents the dependency.

## Test Charter

### Happy path
- Close an `open` visit (no children in care) with several non-voided line items ⇒ `total_gel` = sum of non-voided amounts (VAT-inclusive, tetri), `status='closed'`, `closed_at`/`closed_by` set, `AUDIT_LOG visit.closed` (before/after) written, `billing.visit.closed` emitted with `idempotencyKey=visit:<id>:close`. (AC-1)
- **Mark-paid (desk) by the mother on her OWN visit:** the mother (`visit.mother_id = auth.uid()`) marks her `closed` visit paid ⇒ `status='settled'`, `payment_method='desk'`, `settled_by` = the **mother's** id, `settled_at` set, `AUDIT_LOG visit.settled` (before/after) written, **`billing.visit.settled` emitted exactly once** with `{ visit_id, mother_id, total_gel, payment_method:'desk', idempotency_key:'visit:<id>:settle' }`. (AC-2)
- **Mark-paid (desk) by reception on any visit:** a `reception_admin` marks a `closed` visit paid ⇒ `status='settled'`, `payment_method='desk'`, `settled_by` = the **operator's** id, `settled_at` set, `billing.visit.settled` emitted exactly once. (AC-2)
- **Mother CANNOT mark-paid another mother's visit:** a mother calls mark-paid on a `closed` visit where `visit.mother_id != auth.uid()` ⇒ `403`, no transition, no `billing.visit.settled`, no audit. (§3 ownership)
- Close a visit with **no** non-voided line items ⇒ `total_gel = 0`, visit `closed`, zero total recorded in audit; a subsequent mark-paid settles for 0. (AC-4)

### Boundary / edge cases
- A visit with both voided and non-voided items ⇒ only `voided_at IS NULL` items are summed; voided excluded. (AC-1, EDGE-3)
- A void lands just before close ⇒ finalized total reflects the void (sum is computed at close from current `voided_at`). (EDGE-3)
- Re-close on a `closed`/`settled` visit ⇒ idempotent no-op: no re-sum, no second event, no duplicate audit. (AC-5, EDGE-5)
- **Idempotent re-mark:** mark-paid on an already-`settled` visit ⇒ no-op — `status` stays `settled`, `payment_method`/`settled_by`/`settled_at` unchanged, **no second `billing.visit.settled`**, no duplicate audit. (AC-5, EDGE-6)

### Failure modes
- **Child still `in_care` blocks close (the §10 safety gate):** a visit with ≥1 `custody_records.status='in_care'` ⇒ `409 children_in_care` naming the children; visit stays `open`; no total; no event; no `visit.closed` audit. — the most important negative path. (AC-3, EDGE-1)
- A child slips into `in_care` between review and confirm ⇒ same safety-gate rejection (the gate is re-checked inside the close transaction). (EDGE-1)
- **Settle-before-close rejected:** mark-paid on a still-`open` visit ⇒ `409 visit_not_closed`; no transition, no `billing.visit.settled`, no audit. (the §10 lifecycle order; EDGE-7)
- Non-operator (`mother`/`nanuna`) **close** ⇒ `403`, no change (close stays operator-only — AC-5). Note: mark-paid is **not** operator-only — a mother may mark-paid her own visit (covered above); only a mother on **another** mother's visit gets `403`.
- **Idempotent re-mark across callers:** after the mother marks her own visit paid, a second mark-paid (by the mother or by an operator) ⇒ no-op, `settled_by`/`payment_method`/`settled_at` unchanged, no second `billing.visit.settled`, no duplicate audit. (AC-5, EDGE-6)
- **Concurrent close of the same visit:** two parallel transactions; the total is finalized and `billing.visit.closed` emitted **once**; the loser's conditional update hits 0 rows and resolves to the no-op (AC-5). — **concurrency test with real parallel transactions** (EDGE-2). See `writing-concurrency-tests`.
- **Concurrent mark-paid of the same visit:** two parallel transactions; `status` flips to `settled` and **`billing.visit.settled` is emitted exactly once**; the loser's conditional `WHERE status='closed'` update hits 0 rows and resolves to the no-op; the visit-derived idempotency key guarantees no double settlement. — **concurrency test with real parallel transactions** (EDGE-2, §M+3.4). See `writing-concurrency-tests`.

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| childcare (`custody_records` in-care read) | real (shared DB) | the safety gate; seed in_care + released records (AC-3) |
| identity (role + ownership) | real | close: operator-only role guard (AC-5); mark-paid: mother-owns-visit OR operator (§3 ownership re-check + RLS) |
| Event bus (`billing.visit.closed`) | stub / capture | assert emitted once on real close, key `visit:<id>:close`; NOT on no-op |
| Event bus (`billing.visit.settled`) | stub / capture | assert emitted **exactly once** on real mark-paid, key `visit:<id>:settle`, `payment_method:'desk'`; NOT on re-mark/no-op |
| payments (wallet charge) | not in scope (Wave 2) | assert MVP settle moves no money — desk-paid; Wave 2 `us_settle_visit` emits the same `billing.visit.settled` |
| AUDIT_LOG | real | one `visit.closed` per real close + one `visit.settled` per real mark-paid (before/after); none on block/no-op |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- The finalized money total; child safety (the in-care gate); operator authorization; audit
  integrity; exactly-once settlement.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Closing around a child still in care (safety bypass) | low | **critical** | Hard in-transaction gate on `custody_records.status='in_care'`; reject, no override (§10, AC-3) |
| Double settlement / duplicate `billing.visit.settled` under concurrent mark-paid | med | high | Conditional `WHERE status='closed'` update + visit-derived idempotency key `visit:<id>:settle` (§M+3.4, EDGE-2); the receipt is also de-duped downstream |
| Settling an unclosed (un-finalized) visit | low | high | Mark-paid requires `status='closed'`; an `open` visit is rejected `409 visit_not_closed` (EDGE-7) — and the §10 in-care gate is enforced indirectly because settle requires `closed` |
| Voided item slipping into the total (overcharge) | low | med | Sum filters `voided_at IS NULL` at close time (AC-1) |
| Non-operator **closes** a tab | low | high | Close is operator-only; role guard; `closed_by` from session (§3, AC-5) |
| Mother marks **another** mother's visit paid (IDOR) | low | med | Mark-paid ownership check (`visit.mother_id = auth.uid()`) + RLS own-row → `403`; only operators mark-paid across mothers (§3) |
| Mother marks her own visit paid without actually paying (desk-payment fraud) | low | med | MVP money is collected at the desk regardless of who clicks; `settled_by` records the actor + `AUDIT_LOG visit.settled`; reconciliation is a desk/billing control, not a code block (mother-mark is an allowed action) |
| Re-close / re-mark duplicating audit or re-emitting events | low | med | Idempotent no-op on non-`open` close and on `settled` mark-paid (AC-5/EDGE-5/EDGE-6) |

### Controls required
- Close: operator-only role guard. Mark-paid: mother-owns-visit OR operator (ownership re-check + RLS). `closed_by` / `settled_by` from session (settled_by = whoever marked it paid).
- In-transaction in-care safety gate (hard block) on close; mark-paid requires `status='closed'`.
- Conditional state-transition updates (`WHERE status='open'` for close, `WHERE status='closed'` for
  mark-paid) + visit-derived idempotency keys for exactly-once.
- Non-voided-only sum.
- `AUDIT_LOG visit.closed` (close) + `visit.settled` (mark-paid), before/after; none on block/no-op (§M+2).

## Risks

### RISK-1 (med): Cross-service custody read coupling
The safety gate reads childcare's `custody_records` directly (modular monolith, shared DB). Blast
radius: a childcare schema change to that table could break close. Mitigation: read only the stable
`(visit_id, status)` columns; if childcare extracts later, replace the read with a `custody.status`
query/event. Documented in the billing service doc as a `services_read` dependency.

### RISK-2 (low): Wave 2 reuse of `payment_pending`
The MVP lifecycle is clean (`open → closed → settled`); `payment_pending` is **not used** in MVP and
is reserved for the Wave 2 "wallet auto-charge failed, awaiting manual resolution" sub-state. Blast
radius: Wave 2 must add `payment_pending` back into the active state set and any reception status
filter when it introduces wallet auto-charge (`us_settle_visit`). Mitigation: documented here (D-4);
the `payment_method` column already distinguishes `desk` vs `wallet`. Non-blocking for MVP.

### RISK-3 (low): In-care gate race vs the close transaction
A child could be checked in concurrently with close. Mitigation: the in-care query runs **inside**
the close transaction after `FOR UPDATE` on the visit; the concurrency test covers a child entering
care during close (EDGE-1). A child checked in after a successful close is a new arrival on a new
visit, not this one.

## Non-Functional Requirements
- **NFR-1**: Close and mark-paid endpoints each p95 < 500ms (sum + state update + audit + event emit).
- **NFR-2**: Exactly-once events under concurrency — at most one `billing.visit.closed` per close and
  one `billing.visit.settled` per mark-paid, even under concurrent requests.
- **NFR-3**: The in-care safety gate is never bypassable (no flag/override path; settle cannot reach a
  visit that was never closed).

## Dependencies
- **DEP-1**: `visits` (`us_open_visit`) and `line_items` (`us_post_charges`) tables exist.
- **DEP-2**: childcare `custody_records` with a `(visit_id, status)` index for the safety gate.
- **DEP-3**: The event-bus seam for `billing.visit.closed` (Wave 2 payments consumer) and
  `billing.visit.settled` (consumed by `us_receipt_email` for the settlement receipt).
- **DEP-4**: profiles (child `name`) for the named-children list in the block message.

## Decisions Log

### D-1: Billing finalizes the total; payments collects the money
**Chosen: sum non-voided items into `VISITS.total_gel` and trigger settlement; payments charges (spec D-1, §10, §M+1)**
Rationale (per locked product decision): the service split keeps *what is owed* in billing and *moving money* in payments; close hands off, never charges.
Considered and rejected: billing charges the wallet directly — collapses the boundary and pulls PCI/processor concerns into the spine.

### D-2: Close is hard-blocked while any child is in care
**Chosen: in-transaction reject (no override) until every CUSTODY_RECORD is released (spec D-2, §10)**
Rationale (per locked product decision): §10 — child-in-care blocks visit close; safety release is an explicit act.
Considered and rejected: auto-release at close (breaks the safety chain of custody §7/§M+2); warn-but-allow (defeats the guarantee).

### D-3: Total is VAT-inclusive GEL (tetri), no tips, no separate VAT line
**Chosen: sum non-voided items as a VAT-inclusive integer-minor-unit total (spec D-3, §M+1)**
Rationale (per locked product decision): §M+1 — GEL, VAT-inclusive, no tips; integer minor units avoid float money error.
Considered and rejected: a separate computed VAT line — §M+1 says prices already include VAT.

### D-4: MVP lifecycle `open → closed → settled`; settle via desk mark-paid (resolves spec Q-1/Q-2)
**Chosen: close moves `open → closed` and emits `billing.visit.closed`; a separate `reception_admin` mark-paid action moves `closed → settled` (`payment_method='desk'`, `settled_by`, `settled_at`) and emits `billing.visit.settled`.**
Rationale (per the approved §10 refinement, recorded in business_logic.md): in MVP there is **no in-app payment** — the full itemized VAT-inclusive tab is still calculated in-app, but the mother pays at the desk and reception marks the visit paid. This makes `settled` a real, reachable MVP state and gives the settlement receipt a genuine `billing.visit.settled` producer. `payment_pending` is **reserved** for Wave 2's auto-charge-failed sub-state and is unused in MVP.
Considered and rejected: parking the visit at `payment_pending` after close with no `settled` in MVP (the prior model — leaves `billing.visit.settled` with no producer, so the receipt could never fire); billing setting `settled` at close without a payment act (asserts payment that hasn't happened).

### D-5: Wave 2 wallet auto-charge emits the SAME `billing.visit.settled`
**Chosen: Wave 2 (`us_settle_visit`) replaces the desk mark-paid with an exactly-once wallet auto-charge that performs the same `closed → settled` transition (`payment_method='wallet'`) and emits the same `billing.visit.settled` (same visit-derived idempotency key, §M+3.4).**
Rationale: downstream consumers (notably `us_receipt_email`) bind to `billing.visit.settled` once and never change when wallet payment ships — only the producer of the transition swaps (desk action → auto-charge). The desk mark-paid remains as a Wave-2 fallback.
Considered and rejected: a distinct Wave 2 event (`payments.visit.settled`) — would force the receipt + any other consumer to re-anchor, and split one settlement concept across two event names.

### D-6: Mark-paid is authorized for the mother (own visit) AND reception (any visit)
**Chosen: a mother may mark-paid a visit where `visit.mother_id = auth.uid()`; `reception_admin`/`admin` may mark-paid any visit. Close stays operator-only.**
Rationale (per the approved §3/§10 refinement in business_logic.md): the desk-payment act is a settlement record, not a money-moving privilege — in MVP money is collected at the desk regardless of who marks it. Letting the mother mark her own visit paid supports a mother-driven self-settle flow without weakening the safety/finalization gate (close, which sums the tab and enforces the in-care block, remains operator-only). `settled_by` records whoever performed it, and the ownership re-check (+ RLS) stops a mother touching another mother's visit (`403`).
Considered and rejected: reception-only mark-paid (the prior model — blocks a mother-driven self-settle and adds desk friction); letting the mother also **close** her own visit (would let her finalize her own tab and bypass the operator-run §10 in-care safety gate).

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (settlement / desk-payment workflow) resolved here as the MVP desk
mark-paid path (D-4); spec Q-2 (sync call vs event) resolved as events — `billing.visit.closed` on
close, `billing.visit.settled` on mark-paid (D-4/D-5).)
