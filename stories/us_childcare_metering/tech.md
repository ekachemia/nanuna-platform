---
story_id: us_childcare_metering
status: draft
author: tech-architect
created: 2026-06-26
services:
  - childcare
sensitivity: false
verdict: ready
complexity: medium
services_modified: [childcare, billing]
services_read: [profiles, billing, identity]
service_description_review_needed: yes
---

# Tech Design — Meter childcare into a charge

## Summary

Metering is the **C7** half of the §1 design fact: the same `CUSTODY_RECORDS` row that is the safety
chain of custody is the childcare meter. It is **headless** (no operator UI of its own — UX DL-1):
triggered by the in-process `childcare.custody.released` event (emitted by `us_child_release`), it
computes `metered_minutes` **exactly once** from the authoritative `check_in_at`/`check_out_at`
timestamps (§M+3.4) under the §8 increment rules — **round up to the next 30 min, minimum 30 min, per
child** — sets `billed_gel` from the configurable hourly rate (default **₾20/child-hour = 2000 tetri**,
env `CHILDCARE_RATE_TETRI` — §M+1, D-5b), and creates a `childcare`
`LINE_ITEMS` row on the mother's open VISIT. Per the locked service decomposition (D-3 / Flow 2)
**billing owns LINE_ITEMS**; childcare is the producer. The whole compute-and-post runs in **one DB
transaction** so the metered value and its line item are atomic (§M+3.4 compute-once). Exactly-once is
enforced by **idempotency keyed on the custody record**: `metered_minutes` is computed only while
`metered_minutes IS NULL` (a guarded UPDATE), and a **partial unique index on `LINE_ITEMS(source_ref)
WHERE type='childcare'`** guarantees a retried event cannot create a second childcare line item
(EDGE-1). A child still `in_care` **blocks visit close** (AC-5 / §10) — the close enforcement is owned
by billing's `us_close_visit`; this story specifies the childcare-side invariant it relies on.

Note: although sensitivity is **false** (internal money calc, no sensitive child data on this path),
this is a **money** path — exactly-once and the rounding rules are the correctness risk, covered by
mandatory tests.

## Proposed Approach

- **Headless handler in the `childcare` module** subscribes to the in-process
  `childcare.custody.released` event `{custody_id, child_id, mother_id, visit_id, check_in_at,
  check_out_at}`. No HTTP endpoint, no operator screen (UX DL-1).
- **Compute-once transaction (per custody record):**
  1. **Timestamp guard (EDGE-4):** require `check_out_at IS NOT NULL` and `check_out_at >= check_in_at`.
     If violated → produce **no** charge, write an `AUDIT_LOG` `childcare.metering_skipped`
     data-integrity entry, return. Never bill from client-supplied durations.
  2. **Idempotent compute (AC-1 / EDGE-1):** `UPDATE custody_records SET metered_minutes=$m,
     billed_gel=$g WHERE id=$1 AND metered_minutes IS NULL`. If `rowCount=0` (already metered by a
     prior/concurrent event), the record is already metered → no recompute, no second line item.
  3. **Rounding (AC-2 / EDGE-2 / EDGE-3):** `elapsed = check_out_at - check_in_at` in whole minutes
     (ceil to a minute). `metered_minutes = max(30, ceil(elapsed / 30) * 30)` — round **up** to the
     next 30-min bucket, floor of 30. A duration exactly on a boundary (e.g. 60m) bills that bucket,
     not the next (only times *over* a boundary round up). `billed_gel = (metered_minutes / 60) *
     rate` (env/config `CHILDCARE_RATE_TETRI`, default 2000 = ₾20/child-hour — D-5b), VAT-inclusive (§M+1), 2-dp GEL.
     - **Rate (§M+1):** the childcare rate has a **default of ₾20 per child-hour (= 2000 tetri),
       configurable**. Metering reads the configurable rate at runtime — a settings/config value
       (env `CHILDCARE_RATE_TETRI`, **default 2000**); the default is applied when no override is set,
       never hardcoded into the compute. `billed_gel = (metered_minutes / 60) * rate` from that rate.
  4. **Create the childcare line item (AC-3, billing-owned):** insert `LINE_ITEMS {visit_id, type:
     'childcare', source_ref: custody_id, description: "Childcare — <child name>, <rounded duration>",
     amount_gel: billed_gel}`. The **partial unique index** on `(source_ref) WHERE type='childcare'`
     makes the insert idempotent — a duplicate event raises a unique violation that is swallowed as a
     no-op (EDGE-1). This is the cross-service write into billing; done in the same transaction as the
     metered-minutes UPDATE for atomicity (§M+3.4 compute-once).
  5. Write `AUDIT_LOG` money event for the charge (§M+2).
- **Per-child independence (AC-4):** one event per released custody record ⇒ one metered value + one
  line item per child; two children for one hour = two child-hours / two rows (UX DL-3).
- **Close-block invariant (AC-5):** this story does not implement close; it guarantees the
  child-in-care state billing reads. Billing's `us_close_visit` checks `NOT EXISTS (SELECT 1 FROM
  custody_records WHERE visit_id=$v AND status='in_care')` before allowing close (§10). Cross-ref noted
  in the service doc.
- **Drizzle** adds the `LINE_ITEMS` childcare partial unique index (billing schema) and uses existing
  `custody_records` columns; SQL emitted to `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// In-process event consumed (emitted by us_child_release) — not an HTTP endpoint
export interface CustodyReleasedEvent {
  custodyId: string;
  childId: string;
  motherId: string;
  visitId: string;
  checkInAt: string;   // authoritative
  checkOutAt: string;  // authoritative
}

// Pure metering function (deterministic; unit-tested in isolation)
export function meterMinutes(checkInAt: Date, checkOutAt: Date): number {
  const elapsedMin = Math.ceil((checkOutAt.getTime() - checkInAt.getTime()) / 60000);
  return Math.max(30, Math.ceil(elapsedMin / 30) * 30); // round up to 30, min 30 (§8)
}
export function billedGel(meteredMinutes: number, hourlyRateGel: number): number {
  return Math.round((meteredMinutes / 60) * hourlyRateGel * 100) / 100; // 2-dp GEL, VAT-incl
}

// The childcare line item written into billing (billing owns LINE_ITEMS)
export interface ChildcareLineItem {
  visitId: string;
  type: 'childcare';
  sourceRef: string;     // = custodyId — the idempotency key (§M+3.4)
  description: string;   // "Childcare — <child>, <rounded duration>"
  amountGel: number;
}
```

### Invariants

- `metered_minutes` is computed **exactly once** per custody record, from the authoritative `check_in_at`/`check_out_at` — never recomputed, never from client input (§M+3.4, AC-1).
- Billed time = **ceil to 30-min bucket, minimum 30 min**, per child (§8, AC-2/AC-4). A boundary duration bills its own bucket, not the next (EDGE-3).
- **Exactly one** `childcare` `LINE_ITEMS` per custody record — partial unique index on `(source_ref) WHERE type='childcare'` (§M+3.4, EDGE-1, AC-3).
- The metered-minutes UPDATE and the line-item insert are **atomic** (one transaction) — no metered value without its line item and vice versa.
- Bad/missing timestamps ⇒ **no charge**, audited; never a zero/negative line item (EDGE-4).
- A child still `in_care` on a visit **blocks that visit's close** (AC-5, §10) — invariant billing's `us_close_visit` enforces.
- `LINE_ITEMS` are billing-owned; childcare writes the childcare row as the producer (D-3, Flow 2).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.line_items` | add index | billing-owned table; this story adds the childcare idempotency index. |
| `public.custody_records` | (write) | guarded UPDATE of `metered_minutes`/`billed_gel`. Owned by childcare. |
| `public.audit_log` | (write) | money event for the childcare charge + `metering_skipped` (§M+2). |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| custody_records | metered_minutes | integer | yes→set | — | set once here; guard `WHERE metered_minutes IS NULL` |
| custody_records | billed_gel | numeric(10,2) | yes→set | — | set once here; GEL, VAT-inclusive |
| line_items | (existing) | — | — | — | `type='childcare'`, `source_ref`=custody_id, `amount_gel`, `description` |

> The `line_items` columns themselves are created by the billing visit story; this story relies on them
> and adds only the childcare idempotency index. If billing's table is not yet migrated, the index
> migration is gated on it (DEP-2).

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| line_items | (source_ref) WHERE type='childcare' | **partial UNIQUE** | exactly-once childcare line item per custody record (§M+3.4, EDGE-1) |
| custody_records | (visit_id) WHERE status='in_care' | btree (existing/reused) | "any child still in_care on this visit?" for the close-block (AC-5, §10) |

### Migration steps

1. `CREATE UNIQUE INDEX uniq_line_item_childcare_source ON line_items (source_ref) WHERE type='childcare';` — reversible: `DROP INDEX`. (The §M+3.4 idempotency guard.)
2. (Reuse `idx_custody_in_care_per_nanuna`/a `(visit_id) WHERE status='in_care'` index for the close-block read; add the partial index if not present.) — reversible: `DROP INDEX`.
3. No new columns: `metered_minutes`/`billed_gel` already exist on `custody_records` (created by us_child_checkin_assign).

## Test Charter

### Happy path
- A released record with valid timestamps ⇒ `metered_minutes` computed once, `billed_gel` set from the rate, one `childcare` line item on the open visit with `source_ref=custody_id` and a rounded-duration description, money `AUDIT_LOG` written. (AC-1, AC-2, AC-3)
- Two children of one mother released ⇒ two metered values, two `childcare` line items (two child-hours). (AC-4)

### Boundary / edge cases (the rounding rules — unit tests on `meterMinutes`)
- 12 min ⇒ 30 (minimum floor). (EDGE-2)
- 30m00s ⇒ 30; 30m01s ⇒ 60. (boundary, AC-2)
- 60m00s ⇒ 60 (own bucket, not 90); 60m01s ⇒ 90. (EDGE-3)
- 1h05m ⇒ 90 (round up). (AC-2 example)
- `billedGel(90, rate)` = 1.5 × rate, 2-dp GEL. (AC-2)
- **Default rate:** with no rate override (`CHILDCARE_RATE_TETRI` unset ⇒ default 2000 = ₾20/child-hour), a 45-min stay ⇒ `metered_minutes` rounds to 60 ⇒ `billed_gel = ₾20` (2000 tetri). Confirms the documented default rate yields the right amount. (§M+1)

### Failure modes
- **EDGE-1 concurrent/retried metering (MANDATORY, non-skippable):** the released event fires twice (release + retry) for the **same** record, **real parallel transactions** — `metered_minutes` computed exactly once (guarded UPDATE) **and** exactly one `childcare` line item exists (partial unique index). Assert no double charge and exactly one money audit. (§M+3.4)
- **EDGE-4 missing/non-monotonic timestamps:** `check_out_at` null or `< check_in_at` ⇒ **no** line item, no `metered_minutes`, a `metering_skipped` audit entry; never a zero/negative charge. (data-integrity guard)
- **AC-5 close-block invariant:** with a child still `in_care` on a visit, the close-block predicate `EXISTS(in_care on visit)` is true (the condition billing's `us_close_visit` blocks on); once released+metered it is false. (cross-ref test owned by billing; this asserts the childcare-side state.)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres (guarded UPDATE + partial unique) | real (local `supabase db reset`) | exactly-once tested with parallel event delivery (EDGE-1) |
| us_child_release (event) | real (event seam) | metering triggered by `childcare.custody.released` |
| billing (`LINE_ITEMS`) | real write | childcare line item created on the open visit (Flow 2) |
| profiles (`CHILDREN`) | real read | child name for the line-item description |
| AUDIT_LOG | real | money event on charge; `metering_skipped` on EDGE-4 |

## Threat Model

**Sensitivity flag:** false

> Not security-sensitive (no sensitive child data, no external auth surface on this internal path).
> It **is** a money path — the correctness risks below are functional/financial, not security, and are
> covered by the mandatory exactly-once + rounding tests rather than a Security stage.

### Correctness/integrity risks (money)

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Double-billing on retried event | med | high | Idempotency keyed on custody id: guarded UPDATE + partial unique index on the line item (EDGE-1) |
| Wrong amount (rounding/rate bug) | med | med | Pure `meterMinutes`/`billedGel` unit-tested on all boundaries (AC-2, EDGE-2/3) |
| Zero/negative charge from bad timestamps | low | med | Timestamp guard ⇒ no charge + audit (EDGE-4) |
| Childcare time lost (visit closed with child in care) | low | high | Close-block invariant (AC-5, §10) — owned by billing, asserted here |
| Metering computed from client input | low | high | Only authoritative `check_in_at`/`check_out_at` used; never request durations |

### Controls required
- Idempotency keyed on the custody record (guarded UPDATE + partial unique line-item index).
- Atomic compute + line-item insert (one transaction).
- Money audit on every charge (§M+2).
- Timestamp data-integrity guard.

## Risks

### RISK-1 (med): Cross-service write into billing's LINE_ITEMS
Childcare writes a `childcare` row into billing-owned `LINE_ITEMS` (D-3 / Flow 2). Blast radius: a
schema/ownership coupling between childcare and billing. Mitigation: the write is constrained to
`type='childcare'` rows keyed by `source_ref=custody_id`; the idempotency index lives with the billing
table; ownership is documented (the line item is conceptually billing's, produced by childcare). If
billing later prefers an event-only seam (childcare emits, a billing handler inserts), the contract
(event payload + idempotency key) already supports that refactor.

### RISK-2 (low): Hourly rate is a configurable priced value (with a default)
The childcare rate is configurable (env `CHILDCARE_RATE_TETRI`) with a **default of 2000 tetri =
₾20/child-hour** (§M+1, D-5b). Blast radius: amount only. Mitigation: read at metering time from config,
falling back to the documented default; `billed_gel` reflects whatever rate is set; no rate is hardcoded
into the compute.

## Non-Functional Requirements
- **NFR-1**: Metering handler completes < 300ms per record (one compute + one insert + one audit).
- **NFR-2**: Exactly one childcare line item per custody record under any number of retries (financial invariant).

## Dependencies
- **DEP-1**: `us_child_release` emits `childcare.custody.released` with authoritative timestamps.
- **DEP-2**: billing `LINE_ITEMS` + `VISITS` tables exist (the childcare line item lands there); the partial unique index migration is gated on the `line_items` table.
- **DEP-3**: the childcare rate is read from config (env `CHILDCARE_RATE_TETRI`) with a **default of 2000 tetri = ₾20/child-hour** when unset (§M+1, D-5b); no separate config source is required to bill.
- **DEP-4**: billing `us_close_visit` enforces the close-block reading the childcare `in_care` state (AC-5, §10).

## Decisions Log

### D-1: Compute metered minutes once, from authoritative timestamps
**Chosen: guarded UPDATE `WHERE metered_minutes IS NULL`, keyed on the custody id** (spec D-1, §M+3.4).
Rationale (per locked decision): exactly-once; retries never recompute or re-bill.

### D-2: Round up to 30 min, minimum 30 min, per child
**Chosen: `max(30, ceil(elapsed/30)*30)`, billed per child** (spec D-2, §8/§M+1).
Rationale (per locked decision): matches the domain billing rule exactly; boundary durations bill their
own bucket (EDGE-3); each child meters independently (AC-4).

### D-3: Childcare line item is billing-owned, produced via event
**Chosen: childcare consumes `childcare.custody.released` and writes the `childcare` LINE_ITEM on the open visit** (spec D-3, Flow 2).
Rationale (per locked decision + service_mapping): billing owns the visit spine + all line items;
childcare is a producer. Cross-service write documented (RISK-1).

### D-4: Exactly-once line item via partial unique index
**Chosen: partial UNIQUE on `LINE_ITEMS(source_ref) WHERE type='childcare'`** (§M+3.4, EDGE-1).
Rationale (per locked decision): a declarative guarantee no retry can create a second childcare line item.

### D-5b: Childcare rate defaults to ₾20 per child-hour, configurable
**Chosen: read the rate from config (env `CHILDCARE_RATE_TETRI`) with a **default of 2000 tetri = ₾20 per child-hour**; the default applies when no override is set.**
Rationale (per the approved §8/§M+1 refinement in business_logic.md): the rate is no longer fully OPEN — there is a concrete launch default (₾20/child-hour) so metering produces correct amounts out of the box, while staying configurable for the business to override. The rate is read at runtime, never hardcoded into the compute.
Considered and rejected: a fully-OPEN/no-default rate (the prior model — metering could not bill without an explicit value); hardcoding ₾20 in code (loses configurability).

### D-5: Meter at release (v1), with the close-block as the safety net
**Chosen: meter at release; the §10 close-block guarantees release-then-meter happens before settlement** (resolves spec Q-2).
Rationale (per locked decision + §8/§10): v1 meters at release; no separate close-time metering pass is
needed because close is blocked while any child is `in_care`, so every child is released (and metered)
first. Considered: a fallback metering sweep at close (deferred — the close-block makes it unnecessary).

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (hourly rate) is resolved with a configurable rate defaulting to
₾20/child-hour (= 2000 tetri, `CHILDCARE_RATE_TETRI`), read at runtime (D-5b/RISK-2);
Q-2 resolved as D-5 (meter at release, close-block net). The exactly-once parallel-transaction test
(EDGE-1) is mandatory and non-skippable. Sensitivity false, but this is a money path — the
exactly-once + rounding tests are the correctness gate.)
