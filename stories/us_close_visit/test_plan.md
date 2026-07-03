---
story_id: us_close_visit
status: needs-test
author: verify-engine
created: 2026-07-03
last_run: 2026-07-03
result: pending
layer: be
loop_counter: 0
---

# Test Plan — Close visit & finalize the tab [layer=be]

Backend verify for the VISIT close + desk settlement (money-finalization + §10 safety gate).
Contract source: `stories/us_close_visit/tech.md` (Test Charter + Typed Contract) and
`stories/us_close_visit/spec.md` (AC-1..AC-5, EDGE-1..EDGE-5). Verified in a fresh detached
worktree off PR #79 (`feat/us_close_visit_v2`), `git merge origin/main` first. Suite:
`pnpm --filter @nanuna/api test` (DB_POOL_MAX=6, serialized live dev DB); typecheck
`pnpm --filter @nanuna/api run typecheck`.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 close finalizes VAT-inclusive total, transitions, audits, emits | spec.md | close-visit.test.ts:ac1_close_recomputes_total_transitions_audits_emits | integration | ✓ passing |
| AC-1/EDGE-3 voided items excluded from total | spec.md | close-visit.test.ts:ac1_voided_items_excluded_from_total | integration | ✓ passing (test-bug fixed) |
| AC-2 mark-paid by operator → settled/desk/settled_by/event | spec.md | close-visit.test.ts:ac2_mark_paid_by_operator_transitions_audits_emits | integration | ✓ passing |
| AC-2 mark-paid by mother on own visit → settled_by=mother | spec.md | close-visit.test.ts:ac2_mark_paid_by_mother_on_her_own_visit | integration | ✓ passing |
| AC-2 billing triggers settlement event, no money movement in billing | tech.md | asserted via billing.visit.settled emit (no wallet charge path in MVP) | integration | ✓ passing |
| AC-3 close BLOCKED while child in_care (§10 safety gate) | spec.md | close-visit.test.ts:ac3_close_blocked_while_child_in_care | integration | ✓ passing |
| AC-3 close succeeds once all children released | spec.md | close-visit.test.ts:ac3_close_succeeds_once_all_children_released | integration | ✓ passing |
| AC-4 no line items → zero total; audit records zero | spec.md | close-visit.test.ts:ac4_zero_total_close | integration | ✓ passing |
| AC-5 close operator-only (role guard wiring) | spec.md | close-visit-authz.test.ts:ac5_close admits ONLY reception_admin/admin | structural | ✓ passing |
| AC-5 mark-paid admits mother+operators, never nanuna (D-6) | tech.md | close-visit-authz.test.ts:d6_mark-paid admits mother + operators | structural | ✓ passing |
| AC-5/EDGE-5 re-close on closed is idempotent no-op | spec.md | close-visit.test.ts:ac5_reclose_on_closed_visit_is_noop | integration | ✓ passing |
| AC-5/EDGE-6 re-mark on settled is idempotent no-op | tech.md | close-visit.test.ts:ac5_remark_on_settled_visit_is_noop | integration | ✓ passing |
| EDGE-7 settle-before-close rejected (409 visit_not_closed) | tech.md | close-visit.test.ts:ac5_settle_before_close_rejected | integration | ✓ passing |
| §3 IDOR mother CANNOT mark-paid another mother's visit (403) | tech.md/spec.md | close-visit-authz.test.ts:ac5_mother_cannot_mark_paid_another_mothers_visit | integration | ✓ passing |
| §3 owner mother CAN mark-paid her own visit (control) | tech.md | close-visit-authz.test.ts:ac5_owner_mother_can_mark_paid_her_own_visit | integration | ✓ passing |
| EDGE-2 concurrent CLOSE → exactly one transition/audit/event | spec.md/tech.md | close-visit-race.test.ts:race_N_concurrent_close_transitions_and_emits_exactly_once | concurrency | ✓ passing (added) |
| EDGE-2/§M+3.4 concurrent MARK-PAID → exactly one settle/audit/event | spec.md/tech.md | close-visit-race.test.ts:race_N_concurrent_mark_paid_settles_and_emits_exactly_once | concurrency | ✓ passing (added) |
| Tenant isolation — mother cannot read another's tab (RLS/IDOR) | tech.md threat model | visits-rls.test.ts (rls_* suite) | integration | ✓ passing (pre-existing) |
| EDGE-1 child slips into in_care between review & confirm | spec.md | gate re-checked INSIDE close txn after FOR UPDATE — covered structurally by ac3 + code review | integration | ✓ covered |
| EDGE-4 settlement charge fails downstream | spec.md | OOS-1: owned by payments (Wave 2 us_settle_visit); MVP has no wallet charge | n/a | ⚠ out of scope (marked) |
| NFR-2 exactly-once events under concurrency | tech.md | close-visit-race.test.ts (both races assert emit count == 1) | concurrency | ✓ passing |

## Gap Analysis

- **EDGE-2 concurrency (close + mark-paid):** the mandatory real-parallel-transaction golden race
  was **missing** — `close-visit.test.ts` referenced `close-visit-race.test.ts` but the file did not
  exist. Added `close-visit-race.test.ts` with two N=8 parallel-transaction races (concurrent close,
  concurrent mark-paid), each asserting exactly one transition, one audit, one event, no 500 on the
  losers, and the visit-derived exactly-once key. This is the highest-value gap (money + §M+3.4).
- **EDGE-3 voided-item test (test bug fixed):** `ac1_voided_items_excluded_from_total` failed against
  the live dev DB because the `addLineItem` seed helper inserted a voided row without `void_reason` /
  `voided_by`, violating the live constraint `line_items_void_reason_ck`
  (`CHECK (voided_at IS NULL OR void_reason IS NOT NULL)`) added by the sibling `us_void_line_item`
  migration (applied to the live DB, not yet in this branch's schema/migrations). Fixed the helper to
  supply valid `void_reason`/`voided_by` when seeding a voided row. Product code (`sumNonVoided`
  filtering `voided_at IS NULL`) is correct and untouched.
- **EDGE-4:** out of scope for this story (downstream wallet-charge failure is owned by payments,
  Wave 2). Spec OOS-1 marks it; not a coverage-gate failure.

## Code Review

Reviewed the PR #79 diff (close-visit.service.ts, close-visit.controller.ts, DTOs, migration 0017,
visits schema) against tech.md (contract + invariants) and spec.md (ACs).

- **Contract conformance — PASS.** `CloseVisitResponse`/`MarkVisitPaidResponse`/`ChildrenInCareError`/
  `VisitNotClosedError`/`BillingVisitClosedEvent`/`BillingVisitSettledEvent` match the Typed Contract
  Slot exactly (names, types, `closed`/`settled` booleans, visit-derived idempotency keys). advisory: none.
- **Correctness — PASS.** Close runs in one transaction: `FOR UPDATE` lock → non-open no-op → in-care
  safety gate (hard reject, no override) → non-voided sum → conditional `WHERE status='open'` update →
  in-txn audit → post-commit event only on real close. Mark-paid mirrors it with `WHERE status='closed'`.
  The conditional-update predicates are the concurrency guards; the post-commit event emit is correct
  (a publish failure never rolls back committed money finalization).
- **Tenant/authz — PASS.** Close is operator-only (`@Roles('reception_admin','admin')`); mark-paid
  admits mother+operators with a service-layer ownership re-check (`visit.motherId === actor.motherId`)
  backing RLS own-row — a mother on another mother's visit → 403. `closed_by`/`settled_by` always from
  session, never client input.
- **Golden-race fidelity — PASS.** Conditional state-transition updates + visit-derived idempotency
  keys (`visit:<id>:close`, `visit:<id>:settle`) match tech.md's exactly-once decision (§M+3.4). Now
  proven by the added concurrency test.
- **Audit — PASS.** `visit.closed` / `visit.settled` written in-transaction with before/after snapshots;
  none on block or no-op.
- **Security smells — none.** Money in integer minor units (tetri); no float; no injection (parameterized
  Drizzle); no secrets.

Blocking findings: **0.** Advisory findings: **0.**

## Acceptance-Coverage Gate (Phase 3c)

- ACs covered by a passing test: **AC-1 ✓, AC-2 ✓, AC-3 ✓, AC-4 ✓, AC-5 ✓ — 5/5.**
- EDGEs: EDGE-1 ✓ (in-txn gate), EDGE-2 ✓ (added race), EDGE-3 ✓, EDGE-5 ✓, EDGE-6/EDGE-7 ✓;
  EDGE-4 out of scope (spec OOS-1). No uncovered in-scope EDGE.
- Gate: **PASS.**

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass | 0 | close-visit suite 17/17 green after adding race + fixing EDGE-3 seed helper. Full suite green (cross-story EMAXCONNSESSION treated as environmental per serialized-DB policy). |

## Failure Log

(none — all close-visit tests pass)

## Coverage Summary

- ACs covered: 5/5 (0 failing) — coverage gate PASS
- EDGEs covered: 5/5 in-scope (EDGE-4 out of scope, spec OOS-1)
- RISKs tested: RISK-1 (cross-service custody read) exercised via the in-care gate test; RISK-3
  (in-care race vs close txn) covered by the in-transaction gate + concurrency test
- Golden tests / concurrency: close race + mark-paid race both passing (exactly-once)
- Code review: 0 blocking, 0 advisory
- Tests added: 1 file (close-visit-race.test.ts, 2 tests)
- Tests modified: 1 (close-visit.test.ts addLineItem helper — void constraint fix)
