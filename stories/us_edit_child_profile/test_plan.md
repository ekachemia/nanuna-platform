---
story_id: us_edit_child_profile
status: needs-test
author: verify-engine
created: 2026-06-29
last_run: 2026-06-29
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Edit or archive a child profile [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 edit any field | spec.md | test/profiles/edit-child.test.ts:ac1_edits multiple fields … updated_at bumped | integration | ✓ passing |
| AC-1 invalid merge → no write | spec.md | test/profiles/edit-child.test.ts:ac1_an invalid merged result (future DOB) … NO write | integration | ✓ passing |
| AC-1 DTO validation classes | spec.md | test/profiles/edit-child-dto.test.ts:UpdateChildRequest validation (6 cases) | unit | ✓ passing |
| AC-2 sensitive edit audited before/after, redacted | spec.md | test/profiles/edit-child.test.ts:ac2_editing allergies … redaction; raw value never in trail | integration | ✓ passing |
| AC-2 medical_notes + photo redacted | spec.md | test/profiles/edit-child.test.ts:ac2_editing medical_notes + photo … path never leaks | integration | ✓ passing |
| AC-2 redaction contract (pure) | spec.md | test/profiles/edit-child-dto.test.ts:diffChildForAudit sensitive marker / photo path | unit | ✓ passing |
| AC-3 archive = soft-delete, row retained, audit | spec.md | test/profiles/archive-child.test.ts:ac3_sets archived_at, does NOT delete, child.archived | integration | ✓ passing |
| AC-4 archived hidden from active list, retrievable by id | spec.md | test/profiles/archive-child.test.ts:ac4_absent from listChildren but retrievable | integration | ✓ passing |
| AC-5 archive blocked while in_care (fwd-compat guard) | spec.md | test/profiles/archive-child.test.ts:ac5_custody_records ABSENT ⇒ archive proceeds + race tests below | integration | ✓ passing |
| EDGE-1 edit non-owned child → reject, no write/disclosure | spec.md | test/profiles/edit-child.test.ts:edge1_editing another mother's child rejected … | integration | ✓ passing |
| EDGE-1 archive non-owned child → reject, no archived_at | spec.md | test/profiles/archive-child.test.ts:edge1_archiving another mother's child rejected | integration | ✓ passing |
| EDGE-1 photoUrl outside own prefix rejected | spec.md | test/profiles/edit-child.test.ts:edge1_a photoUrl outside the caller's own prefix rejected | integration | ✓ passing |
| EDGE-2 re-archive idempotent | spec.md | test/profiles/archive-child.test.ts:edge2_already_archived, no 2nd write, no dup audit | integration | ✓ passing |
| EDGE-3 non-sensitive-only edit still audits | spec.md | test/profiles/edit-child.test.ts:edge3_preferences-only writes child.updated; edit-child-dto verbatim | integration+unit | ✓ passing |
| EDGE-4 clearing a sensitive field is audited (not no-op) | spec.md | test/profiles/edit-child.test.ts:edge4_blanking allergies (null) audited; edit-child-dto before{set}→after null | integration+unit | ✓ passing |
| EDGE-5 restore an archived profile | spec.md | (none) | — | ⚠ out of scope — Q-2/D-4: no self-serve restore endpoint in v1; nothing to test |
| no-op PATCH writes nothing | tech.md test charter | test/profiles/edit-child.test.ts:noop_no row write and no audit; edit-child-dto empty diff | integration+unit | ✓ passing |
| NFR-2 / golden: archive ∥ check-in race | tech.md test charter (MANDATORY) | test/profiles/archive-checkin-race.test.ts (3 tests, real parallel txns) | concurrency | ✓ passing |
| forward-compat: custody_records ABSENT (to_regclass) | tech.md DEP-2/RISK-2 | test/profiles/archive-child.test.ts:beforeAll asserts to_regclass null + ac5_ | integration | ✓ passing |
| golden: children RLS cross-tenant backstop | business_logic §3 | test/profiles/children-rls.test.ts (5 tests) | integration | ✓ passing (pre-existing, still green) |

## Gap Analysis

- No new tests were required: the build engine's suite already covers every AC and EDGE plus the
  mandatory golden race and forward-compat guard. Each AC maps to at least one passing test.
- EDGE-5 (self-serve restore) is explicitly out of scope per spec D-3 / tech.md D-4 / Q-2 — no
  endpoint exists, so there is no behavior to verify. Not a coverage gap.

## Code Review

Reviewed `gh pr diff 50` against tech.md (contract) and spec.md (ACs).

- **Tenant scoping** — `advisory/clean`. `updateChild` and `archiveChild` derive `motherId` from
  `tenantScope.tenantFilter(principal)` (session-only; `tenant-scope.ts` never reads a client value)
  and scope every read/write with `WHERE id = :child AND mother_id = :motherId`. RLS on
  `public.children` is the backstop (children-rls.test.ts green). Matches Invariant "edit/archive only
  on a child owned by auth.uid()".
- **No enumeration oracle (EDGE-1)** — `clean`. A non-owned/missing row throws `NotFoundException`
  inside the owner-scoped query; foreign and absent rows are indistinguishable. No leakage.
- **Audit redaction (AC-2, §M+2)** — `clean`. `diffChildForAudit` records only changed fields;
  sensitive fields (`allergies`, `medicalNotes`, `photoUrl`) collapse to `{ set: true }` / `null`
  presence markers — raw health values and photo paths never enter before/after. Asserted both at the
  pure-function level and against the live audit_log row (redaction scan for `peanuts`/`asthma`/photo
  paths). Clearing a sensitive value is `{set:true} → null` (EDGE-4), a real audited change.
- **Soft-delete semantics (AC-3, D-1)** — `clean`. Archive sets `archived_at`/`updated_at` only; never
  a physical delete. Row remains; `child.archived` audit written with actor = mother.
- **Forward-compat `to_regclass` guard (DEP-2/RISK-2)** — `clean and correct`. `hasOpenCustody` issues
  a **separate** `SELECT to_regclass('public.custody_records')` statement first and returns `false`
  when absent; the `EXISTS` naming `public.custody_records` is only issued when the table is present —
  necessary because Postgres resolves relations at parse time, so a single combined statement would
  fail to parse with the table absent. The table-absent path is exercised by archive-child.test.ts
  (beforeAll asserts `to_regclass` is null); the table-present active path is exercised by the race
  test's throwaway fixture. Both run inside the caller's transaction under the `children` FOR UPDATE
  lock.
- **Archive ∥ check-in cooperating-lock contract (D-5/NFR-2)** — `clean (forward dependency noted)`.
  Archive takes `SELECT … FROM children WHERE id=:child AND mother_id=:m FOR UPDATE`, asserts no
  `in_care` record under the lock, then sets `archived_at`. This is correct **only** because the
  childcare check-in path (`us_child_checkin_assign`, not yet built) is contractually required to take
  `FOR UPDATE` on the **same** `children` row and assert `archived_at IS NULL` before inserting. The
  race fixture simulates exactly that cooperating protocol and proves exactly-one-wins under real
  parallel transactions and both interleavings. RISK-2 stands: in production the guarantee holds only
  once childcare ships its cooperating lock — a documented build-order item, not a defect in this PR.
- **Verdict: no blocking findings.** Advisory only. The cooperating-lock dependency is a known,
  documented forward dependency (RISK-2/DEP-4), correctly scoped out of this story.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | 19 files / 129 tests green; typecheck clean. Suite ~132s sequential. |

## Failure Log

(none)

## Coverage Summary

- ACs covered: 5/5 (all passing)
- EDGEs covered: 4/4 testable (EDGE-5 out of scope — no restore endpoint in v1)
- Golden / concurrency: archive ∥ check-in race PASSING (mandatory, real parallel txns, both
  interleavings); children RLS cross-tenant backstop PASSING
- Code review: 0 blocking, 0 advisory-with-action (cooperating-lock is a documented forward dep)
- Typecheck: clean
- Acceptance-coverage gate: PASS

---

# Test Plan — Edit or archive a child profile [layer=fe]

<!-- fe lane verify (us_edit_child_profile). loop_counter (fe): 0 -->

## Coverage Matrix (fe)

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 edit form pre-filled from current values | spec.md / ux.md | tests/e2e/children_edit.spec.ts:ac1_edit_form_is_prefilled_from_the_childs_current_values | e2e | ✓ added, passing |
| AC-1 change a field + save → only-changed PATCH, routes back to view | spec.md | tests/e2e/children_edit.spec.ts:ac1_changing_a_field_and_saving_patches_only_the_change_and_routes_back_to_view | e2e | ✓ added, passing |
| AC-1 invalid merged result (clear name) → inline error, no request | spec.md | tests/e2e/children_edit.spec.ts:ac1_invalid_merged_result_clear_name_blocks_save_with_inline_error_no_request | e2e | ✓ added, passing |
| AC-1 partial-diff body builder (only-changed, name trim, no mother_id) | tech.md contract | tests/unit/edit_child_client.test.ts:buildUpdateBody (5 cases) | unit | ✓ passing |
| AC-1 validateAddChild reused on edit (blank name / future DOB) | spec.md | tests/unit/edit_child_client.test.ts:validateAddChild reused on edit (2) | unit | ✓ passing |
| AC-1 submitUpdateChild maps 200→updated / 400→errors / 404 / 5xx | tech.md contract | tests/unit/edit_child_client.test.ts:submitUpdateChild (4) | unit | ✓ passing |
| AC-3 archive confirm → success routes back to active list | spec.md / ux.md | tests/e2e/children_edit.spec.ts:ac3_archive_confirm_then_success_routes_back_to_the_active_list | e2e | ✓ added, passing |
| AC-3 cancel in confirm dialog does not archive | ux.md | tests/e2e/children_edit.spec.ts:ac3_cancel_in_the_confirm_dialog_does_not_archive | e2e | ✓ added, passing |
| AC-4 archived child → Archived indicator, edit/archive hidden | spec.md / ux.md | tests/e2e/children_edit.spec.ts:ac4_an_archived_child_shows_the_archived_indicator_and_no_edit_archive_actions | e2e | ✓ added, passing |
| AC-4 getChild resolves from active list; archived/unknown→not_found | tech.md contract | tests/unit/edit_child_client.test.ts:getChild via active list (3) | unit | ✓ passing |
| AC-5 in-care child → blocked notice (200 body status), no archive | spec.md / ux.md | tests/e2e/children_edit.spec.ts:ac5_in_care_child_shows_the_blocked_notice_and_does_not_archive | e2e | ✓ added, passing |
| AC-5 submitArchiveChild maps child_in_care from 200 body | tech.md contract | tests/unit/edit_child_client.test.ts:ac5_maps_child_in_care… | unit | ✓ passing |
| EDGE-1 not-owned/archived child → neutral not-found, no disclosure | spec.md | tests/e2e/children_edit.spec.ts:edge1_a_not_owned_or_archived_child_resolves_to_a_neutral_not_found_no_disclosure | e2e | ✓ added, passing |
| EDGE-1 submit/archive 404 → not_found, no enumeration | spec.md | tests/unit/edit_child_client.test.ts:edge1_maps_404… (2) | unit | ✓ passing |
| EDGE-2 already-archived → neutral idempotent (status, not alert) | spec.md / ux.md | tests/e2e/children_edit.spec.ts:edge2_already_archived_is_a_neutral_idempotent_result | e2e | ✓ added, passing |
| EDGE-2 submitArchiveChild maps already_archived | spec.md | tests/unit/edit_child_client.test.ts:edge2_maps_already_archived_idempotent | unit | ✓ passing |
| EDGE-3 no-change save → neutral message, no request (true no-op) | spec.md | tests/e2e/children_edit.spec.ts:edge3_no_change_save_shows_a_neutral_message_and_issues_no_request | e2e | ✓ added, passing |
| EDGE-3 isNoChange / empty body for no actual change | tech.md contract | tests/unit/edit_child_client.test.ts:edge3_no_actual_change_is_a_no_op_empty_body | unit | ✓ passing |
| EDGE-4 clear a previously-set sensitive field → explicit null PATCH | spec.md | tests/e2e/children_edit.spec.ts:edge4_clearing_a_previously_set_sensitive_field_patches_explicit_null + unit edge4 (2) | e2e+unit | ✓ added/passing |
| EDGE-5 self-serve restore | spec.md | (none) | — | ⚠ out of scope — Q-2/D-4: no restore control in v1 UI; nothing to test |
| a11y: sensitive section labelled restricted; owner value shown | ux.md | tests/e2e/children_edit.spec.ts:a11y_sensitive_section_is_labelled_restricted_and_owner_values_are_shown | e2e | ✓ added, passing |
| Required UI state: error + retry (load failure) | ux.md | tests/e2e/children_edit.spec.ts:error_state_shows_retry_then_recovers | e2e | ✓ added, passing |
| §M+2: no sensitive value in URL/title | spec.md / ux.md | asserted within ac1_changing… + a11y_sensitive… (url/title scans) | e2e | ✓ added, passing |

## Gap Analysis (fe)

- The edit FORM had unit coverage (edit_child_client, 21 tests) but **no e2e**. Filled the gap with
  `apps/web/tests/e2e/children_edit.spec.ts` (13 tests) covering the edit form (pre-fill, only-changed
  PATCH + route-back, validation block, no-change, EDGE-4 null clear, EDGE-1 not-found, error+retry)
  and the profile-view archive flows (confirm→success, cancel, AC-5 blocked, EDGE-2 already-archived,
  AC-4 archived indicator, a11y restricted section) — none of which the create/list specs exercised.
- The view + archive entry points are part of this story's screens; before this run only the
  create/list e2e existed, so the edit/view/archive screens had no browser coverage at all.
- EDGE-5 (self-serve restore) is out of scope per spec D-3 / tech D-4 / Q-2 — no UI control exists.

## Code Review (fe)

Reviewed `gh pr diff 51` against tech.md (contract) and spec.md/ux.md (ACs).

- **Contract conformance — clean.** `buildUpdateBody` emits only changed fields; a cleared care field
  becomes explicit `null` (EDGE-4); `name` is trimmed and never nulled; **`mother_id` is never sent**
  (§3, grep-confirmed — the only `motherId` references are the pre-existing create photo-path code).
  PATCH `/v1/profiles/children/:id`, archive `POST /.../archive`; the three `ArchiveChildResponse`
  statuses are surfaced verbatim and routed to distinct screens.
- **No-endpoint-invention / EDGE-1 — clean.** There is no single-child GET on the merged backend;
  `getChild` resolves from the owner's session-scoped active list, so archived / unknown / not-hers
  are indistinguishable `not_found` (anti-enumeration). Server scopes by `auth.uid()`; a 401/403
  redirects via `authzFetch` before any data paints.
- **Sensitivity (§M+2) — clean.** Photo rendered as an initials avatar; its Storage path never enters
  the DOM/URL/alt/title. Sensitive values shown only under the restricted-labelled section. e2e
  asserts no sensitive token (`peanut`/`allerg`/`medical`/`photo`) leaks into the URL or document
  title on view or after save.
- **i18n ka+en — clean.** All new copy added to both locale blocks; no hardcoded UI literals in the
  components (grep-confirmed). `children.edit.*` + reused `children.add.*` keys.
- **Required UI states + a11y — clean.** loading / error+retry / notFound / ready on both view and
  edit; confirm dialog `role=dialog` + `aria-modal` + labelled; blocked notice `role=alert`;
  already-archived neutral `role=status`; inputs labelled with `aria-invalid` + `aria-describedby`;
  error summary links focus the offending field.
- **Advisory (non-blocking):** components call `t("en", …)` with a hardcoded `"en"` locale rather
  than the active locale — but this mirrors the existing create/list/staff FE components (a
  lane-wide pre-existing pattern), so it is not a regression introduced by this story. Advisory only;
  does not block.
- **Verdict: 0 blocking, 1 advisory.**

## Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | typecheck clean; build OK (both /[childId] + /[childId]/edit routes compile); vitest 118/118; playwright 80/80 (incl. 13 new children_edit). One test-bug fixed mid-run (see Failure Log). |

## Failure Log (fe)

### FIXED (test bug): edge2_already_archived_is_a_neutral_idempotent_result
**Category**: test bug (not a code bug)
**Expected (initial assertion)**: `getByRole('alert')` count 0
**Actual**: count 1 — a Next.js **dev-overlay empty `alert` portal** element, unrelated to the
component, which correctly renders the neutral message in a `role="status"` region.
**Fix**: assert the neutral message is inside a `status` (polite) region
(`getByRole('status').filter({ hasText: 'already archived' })`) — which is the real EDGE-2 contract
("neutral, not an error") — rather than blanket-counting framework `alert` elements. No product code
changed.

## Coverage Summary (fe)

- ACs covered: 5/5 (all passing) — AC-1, AC-3, AC-4, AC-5 via e2e+unit; AC-2 (audit before/after
  redaction) is a backend behavior fully covered in the be lane — the fe never surfaces raw sensitive
  values into URL/title (asserted here).
- EDGEs covered: 4/4 testable (EDGE-5 out of scope — no restore UI in v1).
- Required UI states: loading / error+retry / notFound / ready — covered.
- i18n: ka+en present for all new keys; a11y: dialog/alert/status roles + labelled inputs covered.
- Code review: 0 blocking, 1 advisory (hardcoded `t("en")` locale — pre-existing lane pattern).
- Typecheck: clean. Build: clean. Acceptance-coverage gate: PASS.
