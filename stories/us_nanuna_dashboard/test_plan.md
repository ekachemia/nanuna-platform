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

---

## Verify — [fe]

Verified 2026-07-03 · layer=fe · loop_counter: 0 · result: **GREEN** · PR #92 (issue #25).

Frontend caregiver app area (`/caregiver`, role `nanuna`; app_map J5). Binds to the MERGED backend
childcare dashboard surface (PR #81). Sensitivity TRUE ⇒ on green the PR merge is DEFERRED to the
Security agent; this stage advances `test → security`.

Fresh detached worktree off `feat/fe_us_nanuna_dashboard`; `origin/main` already an ancestor of the
branch (fully merged) — the expected additive unions were already resolved on the branch:
`messages.ts` (39 caregiver keys, ka+en parity), `globals.css` (`.field` extended to `textarea` —
both `input` and `textarea` selectors kept). No manual conflict resolution needed.

### Coverage Matrix (fe)

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 lists only her in_care children (scoped by session) | spec.md | dashboard_client.test.ts:ac1_lists_only_her_in_care_children_scoped_by_session | unit (binding) | ✓ passing |
| AC-1 (behavior, list + badges) | spec.md | nanuna_dashboard.spec.ts:ac1_edge4_lists_only_her_assigned_in_care_children_with_safety_badges | e2e | ✓ passing |
| AC-1/§3 no caregiver id sent by client (GET, no body) | tech.md Invariants | dashboard_client.test.ts:ac1_lists…_scoped_by_session (asserts body undefined, url has no `nanuna`) | unit | ✓ passing |
| AC-2 sensitive care data surfaced for a held child | spec.md | dashboard_client.test.ts:ac2_returns_sensitive_care_data_for_a_held_child | unit | ✓ passing |
| AC-2 (behavior, safety sections + values) | spec.md | nanuna_dashboard.spec.ts:ac2_care_card_surfaces_sensitive_safety_data | e2e | ✓ passing |
| AC-3 / EDGE-3 IDOR direct non-assigned id ⇒ forbidden, no data | spec.md | dashboard_client.test.ts:ac3_edge3_idor_direct_non_assigned_id_yields_forbidden_with_no_data | unit | ✓ passing |
| AC-3 / EDGE-3 (behavior, inline not-yours, no bounce to /403) | spec.md | nanuna_dashboard.spec.ts:ac3_edge3_idor_non_assigned_child_shows_inline_not_yours_no_data | e2e | ✓ passing |
| AC-3 non-caregiver 403 on dashboard ⇒ redirect /403, never paints | spec.md/threat | dashboard_client.test.ts:ac3_403_forbidden_rethrows_authz_redirect_and_never_paints_children ; nanuna_dashboard.spec.ts:ac3_non_caregiver_403_on_dashboard_redirects_to_403_never_paints | unit + e2e | ✓ passing |
| AC-4 log a care note (POST childId+note only) ⇒ created | spec.md | dashboard_client.test.ts:ac4_posts_childId_and_note_only_and_maps_201_to_created | unit | ✓ passing |
| AC-4 (behavior, confirmation + appears in feed) | spec.md | nanuna_dashboard.spec.ts:ac4_log_a_care_note_shows_confirmation_and_appears_in_feed | e2e | ✓ passing |
| AC-4 recent-entries feed (scoped) | spec.md | dashboard_client.test.ts:ac4_returns_her_recent_entries_for_the_child | unit | ✓ passing |
| AC-4 empty/blank note rejected client-side (no request) | spec.md/ux DL-4 | dashboard_client.test.ts:ac4_rejects_an_empty_or_blank_note ; nanuna_dashboard.spec.ts:ac4_empty_note_blocked_inline_no_request | unit + e2e | ✓ passing |
| AC-5 no billing on dashboard | spec.md | nanuna_dashboard.spec.ts:ac1_edge4… (asserts wallet/invoice/₾/GEL count 0) | e2e | ✓ passing |
| AC-5 no billing on care card | spec.md | nanuna_dashboard.spec.ts:ac2_care_card… (asserts wallet/invoice/₾/GEL count 0) | e2e | ✓ passing |
| AC-5 no billing field on any bound shape (structural) | tech.md NFR-2 | dashboard_client.test.ts (contract types carry no money field) | unit (types) | ✓ passing |
| EDGE-1 no assignments ⇒ clean empty state (not error) | spec.md | dashboard_client.test.ts:edge1_empty_list_maps_to_ok_with_empty_array ; nanuna_dashboard.spec.ts:edge1_empty_state_when_no_children_in_care | unit + e2e | ✓ passing |
| EDGE-2 released mid-session (care-card load) ⇒ inline neutral, no redirect | spec.md/ux DL-5 | dashboard_client.test.ts:edge2_released_child_yields_forbidden_inline_not_a_redirect_to_403 | unit | ✓ passing |
| EDGE-2 released before save ⇒ refused, returned to dashboard | spec.md | dashboard_client.test.ts:edge2_edge3_403_maps_to_forbidden_inline_no_row ; nanuna_dashboard.spec.ts:edge2_released_before_save_refuses_and_returns_to_dashboard | unit + e2e | ✓ passing |
| EDGE-4 child appears on exactly one dashboard | spec.md | nanuna_dashboard.spec.ts:ac1_edge4… (list is the scoped set only) | e2e | ✓ passing |
| Session expiry (401) ⇒ redirect to /login (care card + activity) | ux/authz | dashboard_client.test.ts:session_expiry_401_redirects_to_login_and_rethrows (×2) | unit | ✓ passing |
| Transport/malformed-body ⇒ error+retry (all 4 bindings) | derived (EP) | dashboard_client.test.ts (5xx / malformed / network cases) ; nanuna_dashboard.spec.ts:dashboard_error_shows_retry_then_recovers / care_card_error_shows_retry | unit + e2e | ✓ passing |
| Safety badges scoped to set flags (icon+text; none when all clear) | ux DL-2 (BVA/EP) | nanuna_dashboard.spec.ts:safety_badges_are_scoped_to_set_flags_only | e2e | ✓ passing (added) |
| i18n runtime pattern — all strings via useT(), no hardcoded literals | tech.md/CLAUDE Stack | i18n_no_hardcoded_locale.test.ts (guard) | unit (guard) | ✓ passing |
| i18n ka+en parity (39 caregiver keys, both locales) | tech.md/ux | i18n.test.ts (parity guard) | unit (guard) | ✓ passing |
| a11y — interactive elements have role + accessible name | ux WCAG AA | nanuna_dashboard.spec.ts (getByRole link/button/heading throughout) | e2e | ✓ passing |

### Gap Analysis (fe)

Build-engine tests covered every AC and EDGE at both the binding (unit) and behavior (e2e) layers,
plus the i18n parity + runtime-pattern guards and a11y role queries. One equivalence-class gap filled
(no product code changed):

- **Safety-badge partition (ux DL-2):** no test asserted the all-flags-clear branch
  (`shown.length === 0 → return null`) — a child with no safety flags must surface no badge, and a set
  flag must surface exactly its badge (icon + text). Added
  `nanuna_dashboard.spec.ts:safety_badges_are_scoped_to_set_flags_only` (two children: one allergy-only,
  one all-clear).

### Code Review (fe)

Reviewed the diff (`caregiver-dashboard.tsx`, `care-card.tsx`, `page.tsx` ×2, `lib/childcare/dashboard.ts`,
`messages.ts`, `globals.css`) against tech.md (contract) and spec.md/ux.md (ACs).

| Finding | Severity |
|---|---|
| FE contract types (`DashboardChild`/`DashboardResponse`, `ChildCareCard`, `ActivityEntry`/`ActivityListResponse`) mirror `dto/dashboard.dto.ts` verbatim — names/types/nullability match the merged backend. | advisory (conform) |
| Session-derived scope on the client: no route ever sends a `nanuna_id`; GET dashboard has no body; POST activity body is exactly `{childId, note}`. The `:childId` is only a filter within the scoped set. IDOR-proof at the FE gate (backend RolesGuard + RLS authoritative). | none (correct) |
| Documented deviation — care-card/activity **403 handled INLINE** (neutral "no longer in your care", no bounce to /403) while **401 still redirects to /login** and **dashboard-list 403 still redirects to /403**. Matches the mid-session-release UX (ux DL-5, EDGE-2) and the routing spec for this story. No sensitive data crosses on a 403 (the forbidden branch returns before reading any body). | none (correct, accepted deviation) |
| §4 hygiene: `photoUrl` is never rendered into the DOM (Avatar shows an initial only); no sensitive field appears in a URL or page title. On any denial no card data is painted. | none (correct) |
| AC-5 structural: caregiver app area has no billing route/link/import; no money field on any bound shape; e2e asserts absence of wallet/invoice/₾/GEL on dashboard + care card. | none (correct) |
| i18n: every string via `useT()` (guard-enforced); 39 caregiver keys with ka+en parity (parity guard); `{time}`/`{n}` interpolation via `.replace`. | none (correct) |
| a11y: `role=status` (loading/empty/saved), `role=alert` (error/validation), labelled textarea with `aria-invalid`/`aria-describedby`, safety sections as `<h2>` headings, nav via role=link. WCAG AA safety info is icon + TEXT never colour-alone. | none (correct) |
| `authzTarget()` in `dashboard.ts` re-implements the login-URL construction rather than reusing `authzRedirectTarget` — minor duplication, but intentional (the care-card path bypasses `authzFetch` to keep 403 inline while still honoring 401) and correct (preserves returnTo). | advisory (DRY nit — non-blocking) |

No blocking findings. No product code was modified.

### Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass | 0 | typecheck clean (`tsc --noEmit`). Unit: `@nanuna/web` 25 files / 329 tests passed (incl. dashboard_client 20, i18n parity 6, i18n runtime-pattern guard 2). e2e caregiver spec: 11/11 passed (10 built + 1 gap-fill). Full e2e: 188 passed, only the 2 known `verify.spec.ts` Supabase-env failures (environmental, pre-existing, unrelated) — no landing/home/caregiver failures. |

### Coverage Summary (fe)

- ACs covered: **5/5** (all passing) — acceptance-coverage gate **PASS**
- EDGEs covered: **4/4** (all passing)
- Cross-cutting: i18n ka+en parity + runtime-pattern guards passing; a11y role/name assertions present; loading/empty/error/success states all reachable and tested
- Code review: **0 blocking**, 2 advisory (contract-conform; DRY nit)
- Tests added (fe): 1 (safety-badge partition e2e). Tests modified: 0.
- Routing: sensitivity TRUE ⇒ PR #92 merge DEFERRED to Security; advancing `test → security`.
