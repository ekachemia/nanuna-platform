---
story_id: us_child_checkin_assign
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Check-in & assign a Nanuna (ratio-capped) [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 check-in opens in_care custody on the mother's open visit | spec.md | test/childcare/checkin.test.ts:ac1_check_in_opens_in_care_custody_on_open_visit | integration | ✓ passing |
| AC-2 Nanuna auto-assigned from under-cap pool | spec.md | test/childcare/checkin.test.ts:ac2_nanuna_auto_assigned_from_under_capacity_pool | integration | ✓ passing |
| AC-3 assignment past ratio cap blocked | spec.md | test/childcare/checkin.test.ts:ac3_third_child_on_a_nanuna_who_reaches_cap_is_blocked | integration | ✓ passing |
| AC-4 child already in care cannot be checked in again | spec.md | test/childcare/custody-integrity-race.test.ts:race_serial re-check-in after a live in_care returns already_in_care | integration | ✓ passing |
| AC-5 each child gets its own custody record | spec.md | test/childcare/checkin.test.ts:ac5_each_child_gets_its_own_custody_record_on_the_same_visit | integration | ✓ passing |
| AC-6 assigned Nanuna can read child's safety-critical data | spec.md | test/childcare/checkin.test.ts:ac6_checked_in_child_sensitive_fields_are_present_for_the_assignment | integration | ✓ passing |
| EDGE-1 ratio-cap race (§M+3.6) — GOLDEN | spec.md / tech charter (non-skippable) | test/childcare/ratio-cap-race.test.ts (2 tests, real parallel txns) | concurrency | ✓ passing |
| EDGE-2 double check-in same child (§M+3.3) — GOLDEN | spec.md / tech charter (non-skippable) | test/childcare/custody-integrity-race.test.ts (3 tests, real parallel txns) | concurrency | ✓ passing |
| EDGE-3 no open visit for mother | spec.md | test/childcare/checkin.test.ts:edge3_check_in_without_open_visit_is_refused_no_custody_row | integration | ✓ passing |
| EDGE-4 no caregiver available at all | spec.md | test/childcare/checkin.test.ts:edge4_no_active_nanuna_blocks_with_no_orphaned_row + ac3 (boundary) | integration | ✓ passing |
| CHARTER: archived child rejected | tech.md test charter | test/childcare/checkin.test.ts:archived_child_check_in_is_rejected_with_no_custody_row | integration | ✓ passing |
| CHARTER: archive ∥ check-in race (D-6, §M+3.3) — GOLDEN | tech.md test charter (non-skippable) | test/profiles/archive-checkin-race.test.ts (3) + test/profiles/reception-archive-checkin-race.test.ts (3), real parallel txns | concurrency | ✓ passing |
| CHARTER: mother_id/visit_id server-resolved, not from body (§3) | tech.md test charter | test/childcare/checkin.test.ts:mother_id_and_visit_id_are_server_resolved_... | integration | ✓ passing |
| CHARTER: AC-3 boundary (1<2 ok, 2 not <2 blocked) | tech.md test charter | test/childcare/checkin.test.ts:ac3_third_child_on_a_nanuna_who_reaches_cap_is_blocked | integration | ✓ passing |
| CHARTER: audit per check-in (§M+2) | tech.md test charter | asserted in ac1 (auditCount==1) + custody-integrity-race (checkedInAudits==1) | integration | ✓ passing |

## Golden races (both DB-enforced, real parallel transactions — non-skippable)

- **§M+3.6 ratio cap ≤ 2 (advisory-lock authority):** `ratio-cap-race.test.ts` fires N concurrent
  check-ins; `checkedIn==cap(2)`, rest `ratio_cap_reached`; the primed nanuna's in_care count
  `<= 2` always; `inCareCount(fresh)==2` (DB authoritative). Never exceeds cap. ✓
- **§M+3.3 custody integrity (partial-unique authority):** `custody-integrity-race.test.ts` fires N
  concurrent check-ins of the SAME child; exactly one `checked_in`, N-1 `already_in_care`; exactly
  one `in_care` row; exactly one checked_in audit. Repeated rounds hold the invariant. ✓
- **Archive ∥ check-in (D-6 cooperating `children` FOR UPDATE):** both interleavings; a child is
  never both `archived` and `in_care`; loser gets its defined rejection. ✓ (both the mother-self and
  reception-operator archive paths)

## Gap Analysis

No coverage gaps. Every AC and EDGE maps to at least one passing test. Both mandatory golden races
plus the archive ∥ check-in cooperating-lock race are present with real parallel transactions. No
tests were added (the build engine's suite was already complete against the charter); test-hygiene
fixes were applied (below).

## Documented deviation — validated (not blocking)

The build's assignment uses a **fixed nanuna-id lock-acquisition order** (`ORDER BY id ASC`) instead
of the D-4 tie-break (fewest current / longest-idle). This is CORRECT under concurrency: every
transaction acquires the per-nanuna advisory locks in the same order, so no wait cycle (deadlock) can
form. AC-2 only requires *an* under-cap caregiver, so the tie-break is a best-effort nicety; the
deviation trades it for deadlock-freedom. Validated as sound; not blocked. (RISK-1 in tech.md.)

## Code Review (Phase 3b)

Reviewed the full diff (services/api/src/modules/childcare/*, supabase/migrations/0013_custody.sql,
drizzle schema) against tech.md + spec.md.

| Finding | Severity |
|---|---|
| DTO/contract conformance — matches Typed Contract Slot; adds a `not_found` result variant for a missing/cross-mother child (additive, sensible; not a drift) | advisory |
| Both golden races DB-enforced exactly as designed (partial-unique + advisory-lock+count+conditional-insert) | conformant |
| Cooperating `children FOR UPDATE` + `archived_at IS NULL` present; serializes archive ∥ check-in | conformant |
| Tenancy: mother_id/visit_id/nanuna_id server-resolved; RolesGuard {reception_admin,nanuna}; RLS scopes nanuna reads to own in_care; audit in-transaction | conformant |
| Fixed nanuna-id lock order (deviation) — correct under concurrency, deadlock-free | advisory (validated) |

**Blocking findings: 0. Advisory: 2.**

## Test-hygiene fixes applied (verify engine may modify tests)

Now that `us_child_checkin_assign` OWNS `public.custody_records` (migration 0013), three
pre-existing tests that assumed the table was absent / stood up a throwaway copy were corrected so
they neither churn the shared table nor hold a stale absent-table premise:

1. **test/profiles/archive-checkin-race.test.ts** — no longer `CREATE TABLE`/`DROP TABLE
   public.custody_records`; now `ensureCustodyTable(sql)` (the real migrated table), seeds a real
   nanuna + open visit so the cooperating check-in inserts a FULL valid custody row, and cleans up
   its OWN ROWS only. TOCTOU archive∥check-in assertions unchanged.
2. **test/profiles/reception-archive-checkin-race.test.ts** — identical hygiene fix (same
   create/drop churn on the desk-operator archive path).
3. **test/profiles/archive-child.test.ts** — was a REGRESSION: its `beforeAll` asserted
   `to_regclass('public.custody_records') IS NULL` (table absent) and the AC-5 test framed the guard
   as short-circuiting on an absent table. With 0013 applied the table now EXISTS, so that assertion
   failed. Fixed to assert the table IS present (self-healing via `ensureCustodyTable`) and reframed
   AC-5 to exercise the guard's ACTIVE EXISTS path (present table, no in_care row ⇒ archive
   proceeds). This is a test bug (stale assumption), not a code defect — the archive guard is
   correct.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass (after hygiene fix) | 0 | full API suite; 41 files / 341 tests pass. First pass surfaced 1 pre-existing regression (archive-child stale absent-table assertion), fixed as a test bug; re-run all green. No EMAXCONNSESSION retries needed. DB_POOL_MAX=6. |

## Coverage Summary

- ACs covered: 6/6 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered: 4/4 (all passing)
- RISKs tested: RISK-1 (ratio-cap procedural) covered by EDGE-1 golden race; RISK-2 (advisory-lock key space) exercised implicitly by the ratio-cap race
- Golden tests: all passing (ratio cap, custody integrity, archive ∥ check-in — real parallel txns)
- Full suite: 41 files / 341 tests passing, 0 failing, 0 skipped
