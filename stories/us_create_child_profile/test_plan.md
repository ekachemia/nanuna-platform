---
story_id: us_create_child_profile
status: ready-to-merge
author: verify-engine
created: 2026-06-28
last_run: 2026-06-29
result: pass
layer: fe
loop_counter: 0
---

# Test Plan — Create a child profile [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 required fields succeed | spec.md | test/profiles/create-child.test.ts:ac1_creates a row with mother_id from the session… | integration | ✓ exists |
| AC-1 redaction in audit | spec.md | test/profiles/child-dto.test.ts:ac1_null sensitive fields stay null | unit | ✓ exists |
| AC-2 optional sensitive captured + redacted | spec.md | test/profiles/create-child.test.ts:ac2_stores all optional fields and REDACTS… | integration | ✓ exists |
| AC-2 redaction (pure) | spec.md | test/profiles/child-dto.test.ts:ac2_collapses allergies/medical_notes/photo_url… | unit | ✓ exists |
| AC-3 owned/scoped to mother | spec.md | test/profiles/create-child.test.ts:ac3_motherB never sees motherA's children | integration | ✓ exists |
| AC-3 RLS backstop (un-scoped read) | spec.md | test/profiles/children-rls.test.ts:ac3_motherA un-scoped SELECT * returns ONLY her own child | integration (RLS) | ✓ exists |
| AC-3 RLS by-id IDOR denied | spec.md | test/profiles/children-rls.test.ts:ac3_motherA by-id fetch for motherB's child returns zero rows | integration (RLS) | ✓ exists |
| AC-3 operator read policy | spec.md | test/profiles/children-rls.test.ts:ac3_an operator (reception_admin) MAY read across mothers | integration (RLS) | ✓ exists |
| AC-4 name + DOB required/validated | spec.md | test/profiles/child-dto.test.ts:ac4_rejects a blank/whitespace-only name / ac4_rejects a future dateOfBirth | unit | ✓ exists |
| AC-4 DB CHECK backstop (future DOB) | spec.md | test/profiles/create-child.test.ts:ac4_a future dateOfBirth is rejected by the DB CHECK (no row) | integration | ✓ exists |
| AC-5 multiple children | spec.md | test/profiles/create-child.test.ts:ac5_a mother can create multiple children… | integration | ✓ exists |
| EDGE-1 future/implausible DOB | spec.md | test/profiles/child-dto.test.ts:ac4_today passes / tomorrow rejected / exactly 18y / one day past 18y | unit (boundary) | ✓ exists |
| EDGE-2 two children same name | spec.md | test/profiles/create-child.test.ts:ac5_…two with the SAME name (disambiguated by id) | integration | ✓ exists |
| EDGE-3 photo upload fails → row still created | spec.md | (covered by AC-1: photo omitted ⇒ row created, photoUrl null) | integration | ✓ exists (two-step client upload is fe scope) |
| EDGE-4 oversized free-text | spec.md | test/profiles/child-dto.test.ts:edge4_free-text at exactly 2000 chars passes; 2001 rejected | unit (boundary) | ✓ exists |
| EDGE-5 no sensitive leak into audit | spec.md | test/profiles/create-child.test.ts:ac2_… (audit `after` scan) + child-dto:ac2_ (raw values never present) | integration + unit | ✓ exists |
| Tenancy: forged mother_id insert | tech.md threat model | test/profiles/children-rls.test.ts:ac1_RLS WITH CHECK blocks a mother inserting a child owned by ANOTHER mother | integration (RLS) | ✓ exists |
| Tenancy: photo path outside own prefix | tech.md test charter | test/profiles/create-child.test.ts:rejects a photoUrl that points outside the caller's own prefix | integration | ✓ exists |
| §3: non-mother principal forbidden | tech.md invariants | test/profiles/create-child.test.ts:a staff principal (no tenant root) cannot create a child | integration | ✓ exists |
| RISK-1 photo orphan sweep | tech.md | (none) | — | ⚠ deferred — post-v1 housekeeping (non-blocking, stated in tech.md) |
| RISK-2 DOB bound product guess | tech.md | covered indirectly by EDGE-1 boundary tests | unit | ✓ (constant exercised; product confirmation flagged) |
| No §M+3 golden race | tech.md D-3 | (none — deliberate) | — | n/a — no contended unique/sequence/shared resource (name non-unique, children unbounded). Confirmed by design-critic. |

## Gap Analysis

No gaps. Every spec AC (1–5) and every EDGE (1–5) maps to at least one passing test.
The build engine's test suite already covered the full charter; the verify engine
added no new tests (all coverage present and correct).

- Tests to add: none.
- Tests to update: none.
- Deferred with reason:
  - RISK-1 (photo orphan sweep) — post-v1 housekeeping, non-blocking per tech.md.
  - No concurrency/golden-race test — deliberate per tech.md D-3 and confirmed by the
    design critic; create contends no unique/sequence/shared resource (`writing-concurrency-tests`
    sub-skill considered and found not-applicable for this story).

## Code Review

Reviewed `gh pr diff 48` against tech.md (contract) and spec.md (ACs).

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance — DTO, ChildResponse, redactChildForAudit match the Typed Contract Slot exactly (names, types, FREE_TEXT_MAX=2000, NAME_MAX=200, MAX_AGE_YEARS=18) | advisory (none) | No drift. |
| `mother_id` session-derived via `TenantScopeService.tenantFilter(principal)`; `CreateChildRequest` has no `motherId` field — body cannot forge ownership (§3, D-2) | pass | — |
| Audit redaction — `allergies`/`medical_notes`/`photo_url` collapsed to `{set:true}` markers; raw values asserted absent in audit `after` | pass | EDGE-5 / §M+2 enforced. |
| Insert + audit in one `db.transaction` — audit failure rolls back the create | pass | invariant honoured. |
| RLS `WITH CHECK (mother_id = auth.uid())` on ALL ops; forged-insert denial proven by test | pass | data-boundary backstop. |
| Storage path-scoping — app-side `assertOwnPhotoPath` (first segment === motherId) agrees with Storage RLS `(storage.foldername(name))[1] = auth.uid()::text` (first path segment) | pass | app check and RLS use the same boundary (resolves design-critic F-2 concern for the be layer). |
| No sensitive child data written to logs (no console of raw fields; only redacted audit) | pass | — |
| Shared route for self-service vs operator-on-behalf (us_reception_manage_child) | advisory | Design-critic F-1. Operator path is OOS here; dispatch rule to be reconciled when that story lands. Non-blocking. |
| `special_needs` not redacted (§4 vs §M discrepancy) | advisory | Design-critic F-3. Design is faithful to the locked spec (AC-2 redacts only the three §M-marked fields). Flagged upstream; non-blocking. |

**Blocking findings: 0. Advisory findings: 2 (both inherited from the design review, both out-of-scope for the be layer of this story).**

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | `pnpm --filter @nanuna/api test` — 101 passed (15 files). `pnpm --filter @nanuna/api run typecheck` — clean. Story tests: create-child (8), child-dto (11), children-rls (5) = 24, all green. |

## Failure Log

None.

## Coverage Summary

- ACs covered: 5/5 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered: 5/5 (all passing)
- RISKs tested: 1/2 (RISK-1 deferred — post-v1 orphan sweep; RISK-2 exercised via EDGE-1 bounds)
- Golden tests: n/a — no §M+3 golden race applies to this story (deliberate, confirmed by design critic)
- Typecheck: clean

---

# Test Plan — Create a child profile [layer=fe]

## Coverage Matrix (fe — UI-observable ACs/EDGEs)

Server-only invariants (tenant scoping in the DB, RLS, audit redaction, the audit transaction)
are verified in the be lane (PR #48, merged). The fe lane verifies what the user can see and do,
and that the client never forges ownership or leaks sensitive data.

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 children list (post-create landing) | spec.md / ux.md | children_list.spec.ts:ac1_renders_title_and_add_action | e2e | ✓ exists |
| AC-1 required-only create → success view | spec.md | children_create.spec.ts:ac1_create_required_only_shows_success_and_no_sensitive_in_url | e2e | ✓ exists |
| AC-1 optionals null → "Not provided" placeholders | ux.md | children_create.spec.ts:ac1_create_required_only_shows_success… (asserts "Not provided") | e2e | ✓ exists |
| AC-1 list outcome mapping | spec.md | children_client.test.ts:ac1_returns_children_array_on_ok | unit | ✓ exists |
| AC-1 create 201 mapping | spec.md | children_client.test.ts:ac1_maps_201_created | unit | ✓ exists |
| AC-1 client omits empty optionals | spec.md | children_client.test.ts:ac1_omits_empty_optionals_and_never_sends_mother_id | unit | ✓ exists |
| AC-2 optional sensitive fields captured + restricted display | spec.md | children_create.spec.ts:ac2_create_with_sensitive_fields_sends_them_and_shows_restricted_section | e2e | ✓ exists |
| AC-2 client includes supplied optionals + photo path | spec.md | children_client.test.ts:ac2_includes_supplied_optionals_and_photo_path | unit | ✓ exists |
| AC-3 mother-scoped read — 403 redirects, never paints children | spec.md / threat model | children_list.spec.ts:ac3_403_redirects_to_403_and_never_paints_children | e2e | ✓ exists |
| AC-3 create 403 redirects, never shows success | spec.md / threat model | children_create.spec.ts:ac3_403_redirects_to_403_and_never_shows_success | e2e | ✓ exists |
| AC-4 blank name + missing DOB rejected client-side, no request | spec.md | children_create.spec.ts:ac4_blank_name_and_dob_rejected_client_side_without_request | e2e | ✓ exists |
| AC-4 validation (blank/whitespace name, missing DOB) | spec.md | children_client.test.ts:ac4_blank_or_whitespace_name_is_required / ac4_missing_dob_is_required | unit | ✓ exists |
| AC-4 server 400 → field errors fallback | spec.md | children_client.test.ts:ac4_maps_zod_invalid_request_to_field_errors | unit | ✓ exists |
| AC-5 multiple children listed | spec.md | children_list.spec.ts:ac5_lists_multiple_children_with_age | e2e | ✓ exists |
| AC-5 empty state prompts first child | spec.md / ux.md | children_list.spec.ts:ac5_empty_state_prompts_to_add_first_child | e2e | ✓ exists |
| AC-5 client maps multiple children | spec.md | children_client.test.ts:ac5_returns_multiple_children | unit | ✓ exists |
| EDGE-1 future DOB rejected, no request | spec.md | children_create.spec.ts:edge1_future_dob_rejected_no_request | e2e | ✓ exists |
| EDGE-1 DOB boundaries (today/tomorrow/18y/over-18y/non-calendar) | spec.md | children_client.test.ts:isPlausibleDob (EDGE-1) suite | unit (boundary) | ✓ exists |
| EDGE-3 photo upload failure non-blocking — profile still created, no photoUrl | spec.md | children_create.spec.ts:edge3_photo_upload_failure_is_nonblocking_profile_still_created | e2e | ✓ exists |
| EDGE-3 uploader resolves failed (oversized/unsupported/thrown), never blocks | spec.md | children_client.test.ts:photo upload (EDGE-3 / D-1) suite | unit | ✓ exists |
| EDGE-4 over-limit free-text blocks submit inline (not truncated) | spec.md | children_create.spec.ts:edge4_over_limit_freetext_blocks_submit_inline | e2e | ✓ exists |
| EDGE-4 free-text at 2000 passes, 2001 rejected | spec.md | children_client.test.ts:edge4_freetext_at_2000_passes_2001_rejected | unit (boundary) | ✓ exists |
| §3 mother_id NEVER sent by client | spec.md / threat model | children_create.spec.ts:ac1_… (sentBody === {name,dateOfBirth}) + children_client.test.ts:ac1_omits…never_sends_mother_id | e2e + unit | ✓ exists |
| §M+2 no sensitive data in URL after create | spec.md EDGE-5 (UI projection) | children_create.spec.ts:ac1_…no_sensitive_in_url (url !~ allerg/medical/photo) | e2e | ✓ exists |
| §M+2 / D-1 photo path under own prefix; never a public URL/bytes | tech.md D-1 | children_client.test.ts:d1_path_is_under_the_mothers_own_prefix / edge3_uploaded_returns_path_under_prefix | unit | ✓ exists |
| §M+2 photo path never in DOM (initials avatar) | ux.md / tech.md | Avatar renders initials only (aria-hidden); no list row embeds photoUrl — verified by code review + populated-list e2e | review + e2e | ✓ exists |
| Required UI state: loading | ux.md | children_list.spec.ts (loading → ready transient) | e2e | ✓ exists |
| Required UI state: error + retry recovery | ux.md | children_list.spec.ts:error_state_shows_retry_then_recovers | e2e | ✓ exists |
| Required UI state: empty | ux.md | children_list.spec.ts:ac5_empty_state_prompts_to_add_first_child | e2e | ✓ exists |
| Required UI state: success/confirmation | ux.md | children_create.spec.ts:ac1_/ac2_ (toast "Child added", aria-live) | e2e | ✓ exists |
| a11y: labelled fields + Save reachable by role | ux.md | children_create.spec.ts:ac1_renders_required_fields_and_save (a11y) | e2e | ✓ exists |
| i18n: identical ka/en keys, no empty strings | CLAUDE.md Stack (ka+en) | i18n.test.ts:has identical keys in every locale / has no empty strings | unit | ✓ exists |

## Gap Analysis (fe)

No gaps. Every spec AC (1–5) and every EDGE (1, 3, 4) with a UI-observable projection maps to at
least one passing fe test; EDGE-2 (two children with the same name) and EDGE-5 (no sensitive leak
into the audit trail) are server-side concerns proven in the be lane — their fe-observable
projections (multiple children list, nothing sensitive in URL/title/DOM) are covered here.

Applied `designing-test-cases` (equivalence partitioning, boundary value analysis, decision table,
state transition) and `eliminating-flaky-tests` (Playwright waits on user-observable conditions via
`getByRole`/`getByText`/`toHaveURL`, no sleeps; the list error test forces a steady error state to
be robust to React StrictMode's double effect). No new tests needed — the build engine's suite
already covers the full UI charter.

- Tests to add: none.
- Tests to update: none.
- Deferred with reason: none (fe).

## Code Review (fe)

Reviewed `gh pr diff 49` against tech.md (contract / threat model), spec.md (ACs), and ux.md.

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance — `ChildResponse`, create body, `FREE_TEXT_MAX`/`NAME_MAX`/`MAX_AGE_YEARS` mirror the backend DTO verbatim | pass | No drift from the merged be contract. |
| `mother_id` NEVER sent — `buildCreateBody` emits only name/dob/optionals/photoUrl; asserted absent in unit + e2e | pass | §3 / D-2; client cannot forge ownership. |
| Photo path under the mother's own prefix (`buildPhotoPath` = `<motherId>/<rand>.<ext>`); only the opaque PATH sent, never a public URL/bytes | pass | D-1; agrees with the be own-prefix check + Storage RLS. |
| Sensitive data never in URL/title/DOM — success view routes by `:childId`; URL asserted `!~ allerg/medical/photo`; `Avatar` is `aria-hidden` initials, never embeds photoUrl | pass | §M+2 (UI projection); the initials-avatar approach is correct. |
| EDGE-3 photo failure non-blocking — `uploadChildPhoto` resolves `failed` (never throws); create proceeds with no photoUrl | pass | AC-1 / EDGE-3. |
| Reads/writes route through `authzFetch` — a 401/403 redirects before any data paints | pass | AC-3 UI gate (server guard + RLS remain authoritative). |
| Tokens-only styling (all `var(--…)`; no raw hex) | pass | design-system gate. |
| i18n ka+en — every visible string via `t(...)`; parity test enforces identical keys + no empty strings | pass | i18n gate machine-enforced. |
| a11y — real `<label>`s, `aria-invalid`/`aria-describedby`, focusable error summary, `aria-live` toast, role-based selectors | pass | WCAG AA intent met for create+list. |
| Components render copy via `t("en", …)` for body text; runtime locale not yet bound to user preference (only the title shows a ka secondary line) | advisory | Catalog is fully bilingual and `resolveLocale` exists; this is a locale-wiring follow-up, not a missing-translation defect. Non-blocking. |

**Blocking findings: 0. Advisory findings: 1 (runtime locale wiring — non-blocking; catalog parity is machine-enforced).**

## Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | `pnpm --filter @nanuna/web run typecheck` clean; `run build` clean (both /app/children routes compiled); `run test` — 97 unit passed (9 files; children_client = 24); `run e2e` — 67 Playwright passed (children_list + children_create = 13). |

## Failure Log (fe)

None.

## Coverage Summary (fe)

- ACs covered: 5/5 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered (UI-observable): EDGE-1, EDGE-3, EDGE-4 fully; EDGE-2/EDGE-5 server-side (be lane), UI projections covered here
- Required UI states: loading / empty / error+retry / success — all reachable and tested
- i18n: ka + en, identical keys, no empty strings — machine-enforced
- a11y: labelled fields, aria wiring, role-based selectors — covered
- Code review: 0 blocking, 1 advisory
- Sensitivity: mother_id never sent; nothing sensitive in URL/title/DOM; photo path-only under own prefix — all asserted

