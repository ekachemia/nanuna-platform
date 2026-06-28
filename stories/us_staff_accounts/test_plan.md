---
story_id: us_staff_accounts
status: ready-to-merge
author: verify-engine
created: 2026-06-28
last_run: 2026-06-28
result: pass
layer: be
loop_counter: 0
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
