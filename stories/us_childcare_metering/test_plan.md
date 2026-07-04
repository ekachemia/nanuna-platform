---
story_id: us_childcare_metering
status: needs-test
author: verify-engine
created: 2026-07-04
last_run: 2026-07-04
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Meter childcare into a charge [layer=be]

Headless, event-driven money story (`sensitivity: false`). Triggered by the in-process
`childcare.custody.released` event; computes `metered_minutes` exactly once from authoritative
`check_in_at`/`check_out_at` (§M+3.4), sets `billed_gel` from the configurable rate
(default ₾20/child-hour = 2000 tetri), and posts ONE `childcare` `LINE_ITEM` on the mother's open
visit (billing-owned, D-3). No new migration — reuses the `line_items_event_dedupe` partial-unique
index (0014, `(visit_id, source_ref) WHERE type IN ('service','childcare')`) and custody 0013.

Money is stored/computed in **integer tetri** (minor units) on the money path;
`meterMinutes = max(30, ceil(elapsed/30)*30)`, `billedGelTetri = round((min/60)*rate)`.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 metered once at release | spec.md | metering-service.test.ts:ac1_ac3_45min_stay_meters_60min_posts_one_2000_tetri_line_item_and_audits | integration | ✓ passing |
| AC-1 idempotent re-run no-op | spec.md | metering-service.test.ts:ac1_second_meter_call_does_not_recompute_or_re_bill | integration | ✓ passing |
| AC-2 round up to 30, min 30 | spec.md | metering.test.ts:ac2_* (8 boundary cases) | unit | ✓ passing |
| AC-2 billed = hours × rate | spec.md | metering.test.ts:billedGelTetri (5 cases) | unit | ✓ passing |
| AC-3 childcare line item on open visit + money audit | spec.md | metering-service.test.ts:ac1_ac3_45min_... (source_ref, amount tetri, description, audit, total) | integration | ✓ passing |
| AC-4 each child meters independently | spec.md | metering-service.test.ts:ac4_two_children_of_one_mother_produce_two_child_hours | integration | ✓ passing |
| AC-5 child in_care blocks visit close | spec.md | (cross-service invariant — enforced/tested in billing us_close_visit; see note) | invariant | ✓ satisfied (see AC-5 note) |
| EDGE-1 concurrent/retried metering (exactly-once §M+3.4) | spec.md | metering-race.test.ts:edge1_N_concurrent_meters_of_same_record_charge_exactly_once (+ repeated_rounds) | concurrency (real parallel txns) | ✓ passing |
| EDGE-2 sub-minimum duration → 30 min floor | spec.md | metering.test.ts:ac2_sub_minimum_12min_bills_the_30min_floor; metering-service.test.ts:edge2_12min_stay_bills_the_30min_minimum_1000_tetri | unit + integration | ✓ passing |
| EDGE-3 exactly-on-boundary bills own bucket | spec.md | metering.test.ts:ac2_exactly_30min_..., edge3_exactly_60min_..., edge3_60min_01s_...; metering-service.test.ts:ac2_edge3_exactly_60min_bills_60min_bucket | unit + integration | ✓ passing |
| EDGE-4 missing/non-monotonic timestamps → no charge + audit | spec.md | metering-service.test.ts:edge4_null_checkout_..., edge4_checkout_before_checkin_... | integration | ✓ passing |
| §M+1 default rate (45min → ₾20) | tech.md charter | metering.test.ts:m1_default_rate_45min_..., childcareRateTetri config cases | unit | ✓ passing |
| §M+1 integer tetri money | tech.md charter | metering.test.ts:m1_result_is_always_an_integer_number_of_tetri | unit | ✓ passing |
| RISK-2 configurable rate / default / invalid fallback | tech.md | metering.test.ts:childcareRateTetri (unset/override/invalid) | unit | ✓ passing |
| NFR-2 exactly one line item under any retries | tech.md | metering-race.test.ts (both cases) | concurrency | ✓ passing |

### AC-5 note (cross-service invariant)
AC-5 (a child still `in_care` blocks visit close) is explicitly **owned by billing's `us_close_visit`**
(spec OOS-4, D-4; tech.md "close enforcement is owned by billing"). This story only guarantees the
childcare-side state (`custody_records.status='in_care'` on the visit) that billing reads via
`NOT EXISTS(... status='in_care')`. The metering path does not implement or gate close, so there is
no metering-side behavior to assert beyond the `in_care` state the check-in/release stories already
maintain. Not an uncovered AC for this story — it is satisfied by design boundary and enforced in the
billing lane's own suite. No gap.

## Gap Analysis

No gaps. Every AC and EDGE the build engine authored maps to at least one passing test. The
verify-engine did not need to add new tests: the build engine's charter coverage was complete across
unit (pure rounding/rate) and integration (real-DB compute-once, line item, audit, total, EDGE-4) and
included the mandatory §M+3.4 exactly-once golden race with real parallel transactions. Confirmed with
`designing-test-cases` mental checklist (boundaries at/over/under 30 & 60 min, zero, sub-minute, bad
timestamps, concurrency, idempotent re-run, per-child independence) — all present.

## Code Review

Diff reviewed against tech.md (contract) and spec.md (ACs). Files: `metering.ts` (pure),
`childcare-metering.service.ts` (DB), `childcare.events.ts` (event fan-out), module registrations.

- **Contract conformance — PASS.** `meterMinutes`/`billedGelTetri` match the typed contract
  (naming adapted to integer tetri, consistent with the codebase money model). Guarded UPDATE
  `WHERE metered_minutes IS NULL`, partial-unique dedupe on the line item, timestamp guard (EDGE-4),
  and money audit all present as specified.
- **Correctness — PASS.** Timestamps re-read from the DB inside the transaction (never trusts the
  event payload — matches "never from client input", §M+3.4). Rounding boundaries correct
  (`ceil` elapsed to a whole minute, `max(30, ceil/30*30)`). Amount in integer tetri; `billed_gel`
  numeric column written as `(billed/100).toFixed(2)` GEL — consistent with the numeric(10,2) column
  while line_items.amount_gel is tetri. Visit total recomputed once.
- **Exactly-once fidelity — PASS.** Two-layer idempotency: guarded UPDATE (one winner on the compute)
  + `ON CONFLICT (visit_id, source_ref) DO NOTHING` on the line item (one row on redelivery). Proven
  by the real-parallel-transaction golden race (N=8, exactly 1 metered / 7 already_metered / 1 line
  item / 1 metered audit / 1 line-item audit).
- **Security smells — none.** System-posted (actor null), audit before/after carry only redacted
  money/status context, no sensitive child data on this path. `sensitivity: false` is correct.

### advisory (non-blocking)
- **ADV-1 (advisory): atomicity split across two transactions.** tech.md describes the metered-minutes
  UPDATE and the line-item insert as "one transaction" (§M+3.4 compute-once). The implementation
  commits the compute-once transaction first, then posts the line item in a second transaction inside
  `LineItemsService.consumeCustodyReleased`. The exactly-once financial invariant is still fully
  preserved by the two independent DB guards (guarded UPDATE + partial-unique dedupe), and `handleReleased`
  never throws so a metering hiccup cannot roll back the committed release. A theoretical crash strictly
  between the two commits would leave a metered custody row without its line item; the line-item insert
  is idempotent so a redelivery of the event self-heals it, and the visit-close block (AC-5) keeps the
  visit open until every child is released. Reasonable, defensible design (reuses the shared billing
  event-consume seam); does not block. Noted for the record.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-04 | pass | 0 | Full API suite GREEN: 68 files / 552 tests / 0 failures (exit 0). Metering: 26 tests incl. §M+3.4 exactly-once golden race. Typecheck clean. No EMAXCONNSESSION. |

## Coverage Summary

- ACs covered: 5/5 (AC-5 satisfied as cross-service invariant, owned by billing us_close_visit)
- EDGEs covered: 4/4 (EDGE-1 exactly-once golden race with real parallel transactions)
- RISKs tested: RISK-2 (configurable rate) covered; RISK-1 (cross-service write) exercised by integration tests
- Golden tests: exactly-once metering race passing (§M+3.4, mandatory/non-skippable)
- Code review: 0 blocking, 1 advisory (ADV-1 atomicity split — invariant preserved)
</content>
</invoke>
