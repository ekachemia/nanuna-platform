---
story_id: us_nanuna_dashboard
status: needs-test
author: verify-engine
created: 2026-07-03
last_run: 2026-07-03
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Caregiver dashboard [layer=be]

Read surface over `custody_records` + a care-activity feed (`custody_activity`). Sensitivity TRUE
(sensitive child health data + IDOR scoping). Strict session-derived assignment scoping is the core
requirement (§3/§7); the IDOR check (EDGE-3) is the headline.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 only her in_care children | spec.md | dashboard.test.ts:ac1_dashboard_lists_only_her_in_care_children | integration | ✓ passing |
| AC-1 (RLS backstop) | tech.md RISK-2 | dashboard-rls.test.ts:rls_nanunaA_reads_her_in_care_custody_row | integration (RLS) | ✓ passing |
| AC-2 sensitive data surfaced | spec.md | dashboard.test.ts:ac2_care_card_returns_sensitive_fields_for_her_child | integration | ✓ passing |
| AC-3 cannot see another nanuna's child (IDOR) | spec.md | dashboard.test.ts:ac3_idor_care_card_403_for_other_nanunas_child | integration | ✓ passing |
| AC-3 (RLS backstop, by-id) | tech.md RISK-2 | dashboard-rls.test.ts:rls_nanunaB_cannot_read_nanunaAs_custody_row_even_by_id | integration (RLS) | ✓ passing |
| AC-3 (activity RLS by-id) | tech.md | dashboard-rls.test.ts:rls_nanunaB_cannot_read_nanunaAs_activity_entry_even_by_id | integration (RLS) | ✓ passing |
| AC-4 log activity + audit + feed | spec.md | dashboard.test.ts:ac4_log_activity_writes_row_audit_and_appears_in_feed | integration | ✓ passing |
| AC-4 activity on non-held child forbidden | spec.md | dashboard.test.ts:ac4_activity_on_a_child_not_in_her_care_is_forbidden_no_row | integration | ✓ passing |
| AC-4 empty/blank note rejected | tech.md Test Charter | dashboard-activity-validation.test.ts:activityval_rejects_an_empty_note / _whitespace_only_note | unit (schema) | ✓ passing (added) |
| AC-4 note trimmed | derived (BVA) | dashboard-activity-validation.test.ts:activityval_trims_surrounding_whitespace_on_a_valid_note | unit | ✓ passing (added) |
| AC-5 no billing (visits) | spec.md | dashboard-rls.test.ts:rls_nanuna_read_of_visits_returns_zero_rows | integration (RLS) | ✓ passing |
| AC-5 no billing (line_items) | spec.md | dashboard-rls.test.ts:rls_nanuna_read_of_line_items_returns_zero_rows | integration (RLS) | ✓ passing |
| AC-5 non-nanuna forbidden at service | spec.md | dashboard.test.ts:a_non_nanuna_principal_is_forbidden_at_the_service_backstop | integration | ✓ passing |
| EDGE-1 no assignments ⇒ empty | spec.md | dashboard.test.ts:edge1_no_assignments_returns_empty_list_not_error | integration | ✓ passing |
| EDGE-2 released mid-session (care card) | spec.md | dashboard.test.ts:edge2_care_card_denied_once_child_is_released | integration | ✓ passing |
| EDGE-2 released mid-session (activity) | spec.md | dashboard.test.ts:edge2_activity_denied_once_child_is_released | integration | ✓ passing |
| EDGE-2 under contention (release-vs-log race) | tech.md service (FOR NO KEY UPDATE) | dashboard-release-race.test.ts:race_activity_never_logged_against_an_already_released_assignment | integration (concurrency) | ✓ passing (added) |
| EDGE-2 deterministic tail | derived | dashboard-release-race.test.ts:race_after_release_a_subsequent_log_is_always_denied | integration | ✓ passing (added) |
| EDGE-3 IDOR direct-id (foreign) | spec.md | dashboard.test.ts:ac3_idor_care_card_403_for_other_nanunas_child | integration | ✓ passing |
| EDGE-3 IDOR unknown id | spec.md | dashboard.test.ts:edge3_idor_care_card_403_for_unknown_child_id | integration | ✓ passing |
| EDGE-3 IDOR malformed (non-uuid) id | derived (EP) | dashboard-activity-validation.test.ts:activityval_rejects_a_non_uuid_childId (+ ParseUUIDPipe on path) | unit | ✓ passing (added) |
| EDGE-4 one record per child | spec.md | dashboard.test.ts:edge4_child_appears_only_on_the_assigned_nanunas_dashboard | integration | ✓ passing |
| RLS write denial (insert for non-held child) | tech.md step 3 | dashboard-rls.test.ts:rls_nanunaB_cannot_insert_activity_for_a_child_not_in_her_care | integration (RLS) | ✓ passing |

## Gap Analysis

Existing build-engine tests covered every AC and EDGE at the service layer plus the RLS backstop.
Three gaps were filled by adding tests (no product-code changes):

- **AC-4 empty-note validation** (Test Charter boundary item) — no test asserted the `LogActivityRequest`
  Zod schema rejects empty / whitespace-only notes. Added `dashboard-activity-validation.test.ts`
  (equivalence partitioning: valid / empty / blank; + trim; + bad/missing childId).
- **EDGE-2 under contention** — the service uses `FOR NO KEY UPDATE` specifically to survive a
  concurrent release, but no concurrency test exercised the release-vs-log race. Added
  `dashboard-release-race.test.ts` (real parallel transactions, 8 rounds) — asserts a note is written
  ONLY if its custody was still in_care at insert (with its audit row in the same tx), else denied 403
  with no row/audit leak.
- **EDGE-3 malformed-id class** — covered the non-uuid id class explicitly at the DTO layer.

## Code Review

Reviewed the diff (`dashboard.service.ts`, `dashboard.controller.ts`, `dto/dashboard.dto.ts`,
`0020_custody_activity.sql`, `custody-activity.ts`) against tech.md (contract) and spec.md (ACs).

| Finding | Severity |
|---|---|
| Typed contract (`DashboardResponse`, `ChildCareCard`, `LogActivityRequest`, `ActivityEntry`, `ActivityListResponse`) implemented exactly as tech.md §Typed Contract Slot — names/types/required-ness match. | advisory (conform) |
| Session-derived scope: `nanunaScope()` uses `principal.userId` (auth.uid()), never body/query/path. Controller `@Roles('nanuna')` + service fail-closed backstop. IDOR-proof — the `:childId` filters within the scoped set. | none (correct) |
| Same scoped predicate on list, care-card, activity-write, activity-feed (`nanuna_id = session AND status='in_care'`). Sensitive fields returned only on the care card for a held child; the list carries only boolean safety badges (need-to-know). | none (correct) |
| Audit `after` redacts the note (`'[redacted]'` + `notePresent`) — no sensitive child health data in the trail (§M+2). Audit written in the SAME transaction as the insert (no unaudited note). | none (correct) |
| RLS: `custody_activity` SELECT+INSERT scoped to `auth.uid()` AND a current in_care assignment; `custody_records` nanuna read re-asserted; AC-5 billing denial verified by test (no nanuna grant on visits/line_items). Two-layer scoping agrees (RISK-2 mitigated). | none (correct) |
| `activityFeed` uses `LIMIT 50` (recent-entries) and requires a current in_care EXISTS — a released child's feed returns [] (no lingering read). | none (correct) |

No blocking findings. No product code was modified.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass | 0 | Full `@nanuna/api` suite: 54 files / 439 tests passed (exit 0). Dashboard files: dashboard (13), rls (7), validation (6, added), release-race (2, added). Typecheck clean. `DB_POOL_MAX=6`, serialized runner. Merged origin/main first (additive union conflicts resolved). |

## Coverage Summary

- ACs covered: 5/5 (all passing) — coverage gate PASS
- EDGEs covered: 4/4 (all passing)
- RISKs tested: RISK-2 (two-layer scoping) exercised by RLS + service tests; RISK-1 (new table) is a
  documentation note, not testable
- Golden / concurrency: release-vs-log-activity race added and passing (real parallel transactions)
- Code review: 0 blocking, findings all conform/correct
