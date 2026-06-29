---
story_id: us_staff_accounts
status: ready-to-merge
author: verify-engine
created: 2026-06-28
last_run: 2026-06-28
result: pass
layer: fe
loop_counter: 0
---

# Test Plan — Staff account provisioning [layer=fe]

> The backend lane (`layer=be`) section follows below this frontend section.

## Coverage Matrix [layer=fe]

FE-observable ACs/EDGEs only. Server-only enforcement (AdminGuard authz at the
backend, last-admin set-lock guard) was verified in the be lane — out of fe scope;
the FE asserts it surfaces those server outcomes (403 → /403; `last_admin_protected`).

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 admin creates staff → invite sent | spec.md | tests/e2e/staff_create.spec.ts:ac1_create_staff_shows_invite_sent_confirmation | e2e | ✓ passing |
| AC-1 create maps invited + normalizes email | spec.md | tests/unit/staff_client.test.ts:submitCreateStaff>ac1_maps_invited_and_normalizes_email | unit | ✓ passing |
| AC-1 blank role blocked client-side (no request) | spec.md | tests/e2e/staff_create.spec.ts:ac1_blank_role_is_rejected_client_side_without_a_request | e2e | ✓ passing |
| AC-2 invitee sets password → success + login CTA | spec.md | tests/e2e/staff_accept.spec.ts:ac2_valid_invite_and_password_shows_success_with_login_cta | e2e | ✓ passing |
| AC-2 password min-8 boundary (7 reject / 8 pass) + match | spec.md | tests/e2e/staff_accept.spec.ts:ac2_validation_rejects_short_and_mismatched_passwords; tests/unit/staff_client.test.ts:validateSetPassword>ac2_min8_boundary_and_match | e2e + unit | ✓ passing |
| AC-2 set-password forwards invite token_hash | spec.md / tech.md | tests/unit/staff_client.test.ts:submitSetPassword>ac2_maps_password_set_and_forwards_token_hash | unit | ✓ passing |
| AC-3 admin staff list renders | spec.md | tests/e2e/staff_list.spec.ts:ac3_admin_list_shows_staff_and_their_roles | e2e | ✓ passing |
| AC-3 non-admin 403 → /403, list never painted | spec.md | tests/e2e/staff_list.spec.ts:ac3_non_admin_403_redirects_to_403_and_never_paints_staff | e2e | ✓ passing |
| AC-3 non-admin 403 → /403 on create, no invite-sent | spec.md | tests/e2e/staff_create.spec.ts:ac3_non_admin_403_redirects_to_403_and_never_shows_invite_sent | e2e | ✓ passing |
| AC-4 admin changes role → confirms + correct PATCH body | spec.md | tests/e2e/staff_list.spec.ts:ac4_change_role_updates_and_confirms; tests/unit/staff_client.test.ts:submitChangeRole>ac4_maps_role_changed_with_before_after | e2e + unit | ✓ passing |
| EDGE-1 email already in use → inline message, stays on form | spec.md | tests/e2e/staff_create.spec.ts:edge1_email_in_use_shows_inline_message; tests/unit/staff_client.test.ts:submitCreateStaff>edge1_maps_email_in_use | e2e + unit | ✓ passing |
| EDGE-2 create role selector offers ONLY operator roles | spec.md | tests/e2e/staff_create.spec.ts:edge2_role_selector_offers_only_reception_admin_and_nanuna | e2e | ✓ passing |
| EDGE-2 role-change selector offers ONLY operator roles | spec.md | tests/e2e/staff_list.spec.ts:role_select_offers_only_operator_roles | e2e | ✓ passing |
| EDGE-2 validateCreateStaff rejects blank/mother/admin | spec.md | tests/unit/staff_client.test.ts:validateCreateStaff>edge2_role_must_be_an_operator_role_only | unit | ✓ passing |
| EDGE-3 expired/used invite → "Invite expired", no password set | spec.md | tests/e2e/staff_accept.spec.ts:edge3_expired_or_used_invite_shows_invite_expired; tests/unit/staff_client.test.ts:submitSetPassword>edge3_maps_invite_expired_or_used | e2e + unit | ✓ passing |
| EDGE-3 missing/empty token short-circuits (no network) | tech.md / spec.md | tests/unit/staff_client.test.ts:submitSetPassword>edge3_missing_token_short_circuits_without_network | unit | ✓ passing |
| EDGE-4 last_admin_protected surfaced in UI | spec.md | tests/e2e/staff_list.spec.ts:edge4_last_admin_protected_is_surfaced; tests/unit/staff_client.test.ts:submitChangeRole>edge4_maps_last_admin_protected | e2e + unit | ✓ passing |
| Required UI state — loading skeleton | ux.md | tests/e2e/staff_list.spec.ts:ac3_admin_list_shows_staff_and_their_roles (loading→list) | e2e | ✓ passing |
| Required UI state — empty | ux.md | tests/e2e/staff_list.spec.ts:empty_state_when_no_staff | e2e | ✓ passing |
| Required UI state — error + retry recovery | ux.md | tests/e2e/staff_list.spec.ts:error_state_offers_retry_then_recovers | e2e | ✓ passing |
| Required UI state — transport error keeps form editable (accept) | ux.md | tests/e2e/staff_accept.spec.ts:transport_error_keeps_form_editable | e2e | ✓ passing |
| a11y — set-password labelled fields + roles | ux.md (WCAG AA) | tests/e2e/staff_accept.spec.ts:renders the set-password form with labelled fields (a11y) | e2e | ✓ passing |
| a11y — create form labelled email/role + button | ux.md (WCAG AA) | tests/e2e/staff_create.spec.ts:ac1_renders_form_with_email_and_role_fields (a11y) | e2e | ✓ passing |
| not_found role change mapped (defensive) | tech.md | tests/unit/staff_client.test.ts:submitChangeRole>maps_not_found | unit | ✓ passing |
| Regression — authz_fetch unbound-fetch one-liner | task note / us_role_access_control | tests/unit/authz_fetch.test.ts (12 tests) | unit | ✓ passing (no regression) |

## Gap Analysis [layer=fe]

No gaps. Every FE-observable spec AC (AC-1, AC-2, AC-3, AC-4) and EDGE (EDGE-1,
EDGE-2, EDGE-3) maps to at least one passing test; EDGE-4's UI surface
(`last_admin_protected`) is covered (the guard itself is be-lane). AC-3's central
authz is enforced server-side (be lane / `us_role_access_control`); the FE asserts
defense-in-depth: a 403 redirects to /403 and **never paints staff data or an
invite-sent confirmation**.

Required UI states from ux.md all reachable and tested: loading, empty, error+retry,
success, and the EDGE-3 expired terminal state. i18n: every visible string renders
via `t()` from `lib/i18n/messages.ts` with full ka+en parity for the new
`staff.*` keys (no hardcoded literals in the components). a11y: real `<label>`s,
`aria-invalid`/`aria-describedby`, `role=status`/`role=alert` panels, a `<table>`
with `<th scope=col>`, labelled role `<select>`s, and a show/hide toggle with
`aria-pressed` + discernible name.

## Code Review [layer=fe]

Reviewed the PR #47 diff against tech.md (Typed Contract Slot) and spec.md/ux.md.

| Finding | Severity |
|---|---|
| Contract conformance: FE result unions (`CreateStaffOutcome`, `ChangeRoleOutcome`, `SetPasswordOutcome`, `ListStaffOutcome`) and `StaffUser` mirror the backend DTOs verbatim; the FE never invents a status the server can't emit (each adds only an FE-local `error` transport branch). | advisory (pass) |
| Correct binding to the merged backend surface: GET/POST `/v1/identity/staff`, PATCH `/v1/identity/staff/:id/role`, POST `/v1/identity/staff/set-password`; id is `encodeURIComponent`'d. | advisory (pass) |
| EDGE-2 enforced at the UI: both the create `<select>` and the role-change `<select>` offer ONLY `reception_admin`/`nanuna` (from `OPERATOR_ROLES`); `mother`/`admin` are unreachable, asserted by option value in e2e. `validateCreateStaff` also rejects blank/mother/admin client-side. | advisory (pass) |
| AC-3 defense-in-depth: admin-gated reads/writes route through `authzFetch`; a 403/401 redirects and throws `AuthzRedirect`, so staff data / invite-sent is never painted. Set-password correctly uses a plain fetch (token-driven, NOT admin-gated) — matches the be lane. | advisory (pass) |
| authz-fetch one-line fix: extracts `const doFetch = deps.fetch` before calling, avoiding "Illegal invocation" when the injected fetch is the global. Behavior-preserving — same args, same return; the 12 existing `authz_fetch.test.ts` cases pass unchanged. No regression to `us_role_access_control`. | advisory (pass) |
| i18n: all copy via `t()`; ka+en keys added with parity; the Georgian invitee/set-password screens render under `lang="ka"`. Tokens-only styling (CSS custom properties `var(--...)`), no hardcoded colors/spacing. | advisory (pass) |
| Password is never logged or echoed; set-password is forwarded only in the request body to the server which exchanges the invite token_hash server-side (D-2). FE does no token decoding. | advisory (pass) |
| Minor: `ROLE_LABEL` maps `mother → staff.role.nanuna` to keep the record total; mother rows are never listed for staff (be `listStaff` excludes mothers), so this branch is unreachable. Cosmetic only. | advisory |

No **blocking** findings. The authz-fetch change is behavior-preserving and its
existing unit suite confirms no regression to `us_role_access_control`.

## Run Results [layer=fe]

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | typecheck clean; `next build` clean (3 new routes compiled); unit 73/73 (8 files; authz_fetch 12/12, staff_client 14/14); e2e 54/54 (staff_create 7, staff_list 7, staff_accept 6 + 34 pre-existing). |

## Failure Log [layer=fe]

None.

## Coverage Summary [layer=fe]

- FE-observable ACs covered: 4/4 (AC-1, AC-2, AC-3, AC-4) — all passing — coverage gate PASS
- FE-observable EDGEs covered: 3/3 (EDGE-1, EDGE-2, EDGE-3); EDGE-4 UI surface covered (guard is be-lane)
- Required UI states: loading, empty, error+retry, success, expired — all reachable + tested
- i18n: ka+en parity for all new `staff.*` keys; no hardcoded literals
- a11y: labelled fields, roles/aria, table semantics, show/hide toggle — spot-checked per screen
- Regression: authz_fetch one-liner — 12/12 existing tests pass, no regression to us_role_access_control
- Code review: 0 blocking, all advisory/pass
- Story is **security-sensitive** (`sensitivity: true`) → frontend PR merge DEFERRED to Security agent

---

# Test Plan — Staff account provisioning [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 admin provisions reception_admin | spec.md | staff.test.ts:ac1_admin_provisions_reception_admin | integration | ✓ passing |
| AC-1 admin provisions nanuna | spec.md | staff.test.ts:ac1_admin_provisions_nanuna | integration | ✓ passing |
| AC-2 invitee sets password → usable | spec.md | staff.test.ts:ac2_invitee_sets_password_account_becomes_usable | integration | ✓ passing |
| AC-2 password min-8 boundary | spec.md | staff.test.ts:ac2_password_min_8_boundary | unit (zod) | ✓ passing |
| AC-3 create/change-role/list admin-only wiring | spec.md | staff.test.ts:ac3_{createStaff,changeRole,listStaff}_is_admin_only | unit (metadata) | ✓ passing |
| AC-3 set-password NOT admin-gated (invitee) | spec.md | staff.test.ts:ac3_set_password_is_NOT_admin_gated | unit (metadata) | ✓ passing |
| AC-3 guard behavior (admin passes / others 403) | spec.md (OOS-3) | authz.guard.test.ts (us_role_access_control) | integration | ✓ passing (delegated) |
| AC-4 admin changes role + before/after audit | spec.md | staff.test.ts:ac4_admin_changes_role_audits_before_after | integration | ✓ passing |
| EDGE-1 duplicate email rejected, no 2nd row | spec.md | staff.test.ts:edge1_duplicate_email_rejected_no_second_row | integration | ✓ passing |
| EDGE-1 case/whitespace normalized | spec.md | staff.test.ts:edge1_email_case_and_whitespace_normalized | unit (zod) | ✓ passing |
| EDGE-2 invalid/mother role rejected at schema (create) | spec.md | staff.test.ts:edge2_invalid_or_mother_role_rejected_at_schema | unit (zod) | ✓ passing |
| EDGE-2 invalid role rejected at schema (change) | spec.md | staff.test.ts:edge2_change_role_to_invalid_rejected_at_schema | unit (zod) | ✓ passing |
| EDGE-3 expired/used invite changes nothing | spec.md | staff.test.ts:edge3_expired_or_used_invite_changes_nothing | integration | ✓ passing |
| EDGE-4 last-admin demotion blocked | spec.md | staff.test.ts:edge4_demoting_the_last_admin_is_blocked | integration | ✓ passing |
| EDGE-4 cross-demotion under real concurrency | spec.md / tech.md D-5 / RISK-2 | staff-last-admin-race.test.ts:edge4_cross_demotion_never_reaches_zero_admins | concurrency (real parallel txns) | ✓ passing |
| not_found unknown staff id, no mutation | tech.md charter | staff.test.ts:not_found_for_unknown_staff_id_no_mutation | integration | ✓ passing |
| list staff excludes mothers | tech.md charter | staff.test.ts:list_staff_returns_staff_rows_excluding_mothers | integration | ✓ passing |
| password never written/logged on create | spec.md §M+2 / D-2 | staff.test.ts:password_never_written_anywhere_on_create | integration | ✓ passing |
| Trigger regression — mother signup still defaults role=mother | tech.md DEP-1 | signup.test.ts:ac1_signup_creates_unverified_account_with_mother_role_and_audit | integration | ✓ passing |
| RLS admin policy — admin reads across users | migration 0005 / AC-4 | rls-backstop.test.ts:ac4_admin can read across users | integration | ✓ passing |
| RLS backstop — mother cannot cross-read | migration 0005 / EDGE-1 | rls-backstop.test.ts:edge1_* | integration | ✓ passing |

## Gap Analysis

No gaps. Every spec AC and EDGE maps to at least one passing test. AC-3's central
guard behavior is delegated to `us_role_access_control` (per spec OOS-3 and tech.md
D-4) and covered there (authz.guard.test.ts); this story asserts the staff routes are
actually wired to `@AdminOnly() + JwtAuthGuard + AdminGuard`, and that set-password is
deliberately NOT admin-gated.

The EDGE-4 cross-demotion test uses **real parallel transactions** over the service's
own drizzle pool (not mocks), satisfying the mandatory concurrency requirement. It
asserts the unconditional invariant `count(role='admin') ≥ 1` after both settle, plus
an exactly-one-wins assertion guarded on A/B being the only admins — robust against
leftover admin rows on the shared dev DB.

## Code Review

Reviewed the PR #46 diff against tech.md (contract) and spec.md (ACs).

| Finding | Severity |
|---|---|
| Contract conformance: DTOs (`CreateStaffRequest`, `ChangeRoleRequest`, `SetStaffPasswordRequest`, `StaffUser`, all result unions) match the Typed Contract Slot exactly; role enums constrained to operator roles. | advisory (pass) |
| Last-admin guard locks the admin SET (`SELECT id … WHERE role='admin' FOR UPDATE`) then counts then demotes — matches D-5; the cross-demotion race test confirms it serializes and never reaches zero admins. | advisory (pass) |
| Audit on create (`staff.account_created`) and role-change (`staff.role_changed`, before/after) written in the same transaction as the mutation; password never persisted/logged/audited (redaction tests pass). | advisory (pass) |
| Authz delegated to AdminGuard, not re-implemented; routes correctly wired; set-password correctly NOT admin-gated. | advisory (pass) |
| Trigger change (0005) `handle_new_user()` mirrors `app_metadata.role` with `ELSE 'mother'` fallback; mother signup (`createUser` with no app_metadata) defaults to 'mother' — no regression, confirmed by passing signup suite. | advisory (pass) |
| Migration note: `0005` skips `ALTER TYPE … ADD VALUE 'admin'` because 0001 already defines the enum with `admin`. Deviation from tech.md's proposed step, but correct and harmless (enum already complete). | advisory |
| `changeRole` syncs `auth.users.app_metadata.role` best-effort AFTER commit (durable truth = public.users.role already committed); a failed sync logs but does not roll back. Matches tech.md (JWT claim synced for next refresh; us_role_access_control EDGE-5). | advisory |
| `listStaff` is org-wide (not tenant-scoped) by design — staff have no mother tenant root (context_pack); route is AdminGuard-restricted. RLS backstop test confirms cross-tenant isolation for mother rows. | advisory (pass) |

No **blocking** findings. The trigger-change regression check and the last-admin race
both verified clean.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | 12 test files, 77 tests passed. typecheck clean. Full @nanuna/api suite. |

## Failure Log

None.

## Coverage Summary

- ACs covered: 4/4 (all passing) — coverage gate PASS
- EDGEs covered: 4/4 (all passing)
- RISKs tested: RISK-2 (last-admin concurrency) ✓ via cross-demotion race; RISK-1 (enum ADD VALUE non-reversible) N/A (enum already present in 0001); RISK-3 (admin as distinct role) ✓ reflected in schema + tests
- Golden tests: none apply to this story (§M+3.1–3.6 not touched); the EDGE-4 cross-demotion concurrency test is the story's race-safety guarantee
- Trigger regression: confirmed no regression — mother signup still defaults role=mother (signup suite green)
- Code review: 0 blocking, all advisory/pass
