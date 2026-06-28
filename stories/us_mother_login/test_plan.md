---
story_id: us_mother_login
status: ready-for-verify
author: verify-engine
created: 2026-06-28
last_run: 2026-06-28
result: pass
layer: fe
loop_counter: 0
---

# Test Plan — Mother login, session & password reset [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 successful login issues session | spec.md | test/identity/login.test.ts:ac1_successful_login_issues_session_resets_counter_and_audits | integration | ✓ passing |
| AC-1 (real GoTrue) | tech.md charter | test/identity/login-realauth.test.ts:real_create_confirm_signin_issues_session | integration (live auth) | ✓ passing |
| AC-2 refused until verified, no session | spec.md | test/identity/login.test.ts:ac2_login_refused_until_verified_no_session | integration | ✓ passing |
| AC-3 wrong password generic reject + counter + audit | spec.md | test/identity/login.test.ts:ac3_wrong_password_generic_reject_increments_counter_and_audits | integration | ✓ passing |
| AC-3 unknown email = same generic reject (anti-enum) | spec.md | test/identity/login.test.ts:ac3_unknown_email_same_generic_reject_no_session | integration | ✓ passing |
| AC-4 5th failure locks 15min + audit once | spec.md | test/identity/login.test.ts:ac4_fifth_failure_locks_15min_and_audits_login_locked_once | integration | ✓ passing |
| AC-4 auto-unlock + success resets counter | spec.md | test/identity/login.test.ts:ac4_lock_auto_unlocks_and_success_resets_counter | integration | ✓ passing |
| AC-5 forgot-password issues token, neutral, audits requested | spec.md | test/identity/login.test.ts:ac5_forgot_password_issues_token_neutral_and_audits_requested | integration | ✓ passing |
| AC-6 valid reset sets password, clears lockout, audits completed | spec.md | test/identity/login.test.ts:ac6_valid_reset_sets_password_clears_lockout_and_audits_completed | integration | ✓ passing |
| AC-6 (real GoTrue recovery token end-to-end) | tech.md charter | test/identity/login-realauth.test.ts:real_recovery_token_resets_password_end_to_end | integration (live auth) | ✓ passing |
| AC-6 min-8 password boundary | spec.md / D-4 | test/identity/login.test.ts:ac6_reset_password_min_8_boundary | unit (Zod) | ✓ passing |
| EDGE-1 forgot-password unknown email neutral, no token | spec.md | test/identity/login.test.ts:edge1_forgot_password_unknown_email_neutral_no_audit | integration | ✓ passing |
| EDGE-2 invalid/expired/used recovery token, no password change | spec.md | test/identity/login.test.ts:edge2_invalid_recovery_token_no_password_change | integration | ✓ passing |
| EDGE-3 correct password during lock refused + not extended | spec.md | test/identity/login.test.ts:edge3_correct_password_during_lock_refused_and_lock_not_extended | integration | ✓ passing |
| EDGE-4 email case/whitespace normalization | spec.md | test/identity/login.test.ts:edge4_email_case_and_whitespace_normalized_for_login | integration | ✓ passing |
| EDGE-5 concurrent failures lock atomically at threshold | spec.md | test/identity/login-lockout-race.test.ts:edge5_concurrent_failures_lock_at_exactly_5 | concurrency (real parallel txns) | ✓ passing |
| D-4 password never logged/audited (login paths) | spec.md / §M+2 | test/identity/login.test.ts:d4_password_never_in_audit_for_login_paths | integration | ✓ passing |

### Out of scope for the be lane
- All 9 flat screens (Login form, error notice, locked notice, verify-first notice, forgot-password,
  reset-link-sent, set-new-password, reset success, reset failed) — owned by the **fe** lane.
- OOS-1 signup/verification (`us_mother_signup`); OOS-2 session mechanism (decided D-4: Supabase JWT);
  OOS-3 OAuth/2FA (not v1); OOS-4 staff login (`us_staff_accounts`).

## Gap Analysis

No gaps. Every spec AC-1..AC-6 and EDGE-1..EDGE-5, plus D-4 redaction, maps to at least one passing
test. No tests added or modified by verify — the build engine's coverage was complete and correct.
Real-GoTrue wiring is additionally proven end-to-end (login + recovery) beyond the deterministic
in-memory fake.

## Code Review

Reviewed `gh pr diff 43` against tech.md (Typed Contract Slot + Invariants) and spec.md.

| Finding | Severity | Note |
|---|---|---|
| Atomic lockout increment | (none — correct) | Single-statement `INSERT ... ON CONFLICT DO UPDATE ... RETURNING (failed_count = THRESHOLD) AS caused_lock` correctly avoids the lost-update gap a bare `UPDATE` has on a brand-new counter under concurrency; lock engages once at exactly the threshold (EDGE-5). Confirmed by the real-parallel-transaction race test. |
| Lockout pre-check ordering | (none — correct) | Lock check (`SELECT ... FOR UPDATE`) and verified check both run BEFORE `signInWithPassword`; EDGE-3 test asserts `signInWithPassword` is not called during an active lock and the lock is not extended. AC-2 test asserts no session and no signIn call when unverified. |
| Audit coverage | (none — correct) | login_succeeded / login_failed / login_locked (once) / password_reset_requested / password_reset_completed all written; password never placed in audit payload. d4 test greps the audit blob for `password|token` and the literal passwords — none present. |
| Contract conformance | (none — correct) | DTOs + discriminated results match tech.md Typed Contract Slot exactly (LoginResult, ForgotPasswordResponse, ResetResult, AuthSession). Email normalized via Zod (EDGE-4). |
| Enumeration via response timing (RISK-2) | advisory (deferred) | Unknown-email path calls `signInWithPassword` to keep timing comparable, but the known-email path does extra DB work (lock pre-check, verified check) the unknown path skips, so a timing side-channel may persist. tech.md explicitly defers this to the Security stage (RISK-2 / Q-1). Non-blocking; the story is `sensitivity: true` so Security will run. |
| Shared test harness + client.ts DB_POOL_MAX + vitest sequential | advisory (no harm) | `DB_POOL_MAX ?? 10` preserves the prod pool default of 10 — no runtime behaviour change for other stories. `fileParallelism:false` + forks is test-infra only. fake-supabase-auth / seed-auth-user / retry are reusable test seams. The full 58-test suite (signup, authz, RLS, tenant, role-escalation from other stories) passes unchanged, confirming no regression. |

No blocking findings. No product code modified by verify.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | `pnpm --filter @nanuna/api test` → 10 files / 58 tests passed (80.7s, sequential per vitest.config). typecheck clean. |

## Failure Log

(none)

## Coverage Summary

- ACs covered: 6/6 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered: 5/5 (all passing)
- RISKs tested: RISK-2 (enumeration timing) deferred to Security per tech.md; RISK-1 (lockout DoS) mitigated by auto-unlock (exercised by AC-4 unlock test) + reset-clears-lock (AC-6 test); RISK-3 is a doc-deviation note, not testable.
- Golden tests: none apply to this story (§M+3 races govern visit/custody/booking; the EDGE-5 atomic-counter discipline is covered by a real-parallel-transaction test).
- Code review: 0 blocking, 2 advisory (RISK-2 timing → Security; test-harness no-harm).

---

# Test Plan — Mother login, session & password reset [layer=fe]

The fe lane covers the 9 flat screens (Login form + 3 inline notices, Forgot-password request,
Reset-link-sent confirmation, Set-new-password form, Reset success, Reset failed). Server-only ACs
(lockout logic, audit writes, atomic counter, Supabase token semantics) were verified in the be lane
(PR #43, merged) and are out of fe scope — the fe binds to the merged backend contract and renders
the discriminated server outcomes.

## Coverage Matrix (fe)

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 success → navigate to home | spec/ux | tests/e2e/login.spec.ts:ac1_successful_login_navigates_to_app_home | e2e | ✓ passing |
| AC-1 returnTo honored | ux (us_role_access_control) | tests/e2e/login.spec.ts:ac1_returnTo_is_honored_for_post_login_destination | e2e | ✓ passing |
| AC-1 contract map authenticated+session | tech contract | tests/unit/login_client.test.ts:ac1_maps_authenticated_and_carries_session | unit | ✓ passing |
| AC-2 verify-first notice + resend | spec/ux | tests/e2e/login.spec.ts:ac2_unverified_account_shows_verify_first_with_resend | e2e | ✓ passing |
| AC-2 contract map email_unverified | tech contract | tests/unit/login_client.test.ts:ac2_maps_email_unverified_with_resend_affordance | unit | ✓ passing |
| AC-3 generic invalid notice + clears pw | spec/ux | tests/e2e/login.spec.ts:ac3_wrong_password_shows_generic_invalid_alert_and_clears_password | e2e | ✓ passing |
| AC-3 unknown email indistinguishable (anti-enum) | spec/ux | tests/e2e/login.spec.ts:ac3_unknown_email_is_indistinguishable_from_wrong_password | e2e | ✓ passing |
| AC-3 contract map invalid_credentials (both paths) | tech contract | tests/unit/login_client.test.ts:ac3_maps_invalid_credentials_for_wrong_password + ac3_unknown_email_is_indistinguishable_from_wrong_password | unit | ✓ passing |
| AC-4 account-locked notice, submit disabled (also EDGE-3) | spec/ux | tests/e2e/login.spec.ts:ac4_locked_account_shows_notice_and_disables_submit | e2e | ✓ passing |
| AC-4 contract map locked + retryAfter | tech contract | tests/unit/login_client.test.ts:ac4_maps_locked_with_retry_after | unit | ✓ passing |
| AC-5 forgot → neutral reset-link-sent | spec/ux | tests/e2e/forgot.spec.ts:ac5_existing_email_shows_neutral_confirmation | e2e | ✓ passing |
| AC-5 contract map neutral reset_email_sent | tech contract | tests/unit/login_client.test.ts:ac5_maps_neutral_reset_email_sent | unit | ✓ passing |
| AC-6 valid token → success + login CTA, body={tokenHash,password} | spec/ux + contract | tests/e2e/reset.spec.ts:ac6_valid_token_and_password_shows_success_with_login_cta | e2e | ✓ passing |
| AC-6 set-new-password min-8 + confirm-match validation | spec/ux | tests/e2e/reset.spec.ts:ac6_validation_rejects_short_and_mismatched_passwords | e2e | ✓ passing |
| AC-6 contract map password_updated + forwards tokenHash/password | tech contract | tests/unit/login_client.test.ts:ac6_maps_password_updated_and_forwards_tokenHash_and_password | unit | ✓ passing |
| AC-6 min-8 boundary (7 reject / 8 accept) | spec/D-4 | tests/unit/login_client.test.ts:ac6_rejects_short_password_boundary + ac6_accepts_exactly_8_chars | unit | ✓ passing |
| EDGE-1 forgot unknown email = identical neutral screen | spec/ux | tests/e2e/forgot.spec.ts:edge1_unknown_email_shows_the_identical_neutral_confirmation | e2e | ✓ passing |
| EDGE-1 contract neutral for any email | tech contract | tests/unit/login_client.test.ts:edge1_unknown_email_returns_the_same_neutral_status | unit | ✓ passing |
| EDGE-2 expired/used token → reset-failed + request-new | spec/ux | tests/e2e/reset.spec.ts:edge2_expired_or_used_token_shows_reset_failed_with_request_new | e2e | ✓ passing |
| EDGE-2 contract map expired_or_used | tech contract | tests/unit/login_client.test.ts:edge2_maps_expired_or_used_token | unit | ✓ passing |
| EDGE-2 missing token short-circuits to invalid, no network | tech contract | tests/unit/login_client.test.ts:edge2_missing_token_short_circuits_to_invalid_without_a_network_call | unit | ✓ passing |
| EDGE-3 correct pw during lock refused (submit disabled) | spec/ux | tests/e2e/login.spec.ts:ac4_locked_account_shows_notice_and_disables_submit | e2e | ✓ passing (covered by AC-4 test) |
| EDGE-4 email normalized before send (login) | spec/contract | tests/unit/login_client.test.ts:edge4_normalizes_email_before_sending | unit | ✓ passing |
| EDGE-4 email normalized (forgot) | spec/contract | tests/unit/login_client.test.ts:edge4_normalizes_email | unit | ✓ passing |
| Required state: loading/aria-busy | ux | covered across all 4 forms (submitting state) | e2e/code | ✓ |
| Required state: error/transport fault distinct from creds | ux | login/forgot/reset transport_error_* tests | e2e | ✓ passing |
| Required state: success/confirmation | ux | forgot ac5, reset ac6, login ac1 | e2e | ✓ passing |
| Required state: inline empty-field validation | ux | login/forgot inline_validation_* + reset ac6 validation | e2e | ✓ passing |
| a11y: labelled keyboard-reachable fields + toggle aria-pressed | ux WCAG AA | login/forgot/reset "renders … (a11y)" tests | e2e | ✓ passing |
| a11y: role=alert / role=status notices | ux WCAG AA | asserted via getByRole('alert')/heading in outcome tests | e2e | ✓ passing |
| i18n: ka+en parity, all strings from catalog | Stack i18n gate | tests/unit/i18n.test.ts (catalog parity) + components render en+ka inline | unit/code | ✓ passing |

### Out of scope for the fe lane
- All server-side ACs/EDGEs: lockout counter logic (AC-4 server), atomic concurrent counting
  (EDGE-5), audit writes (§M+2), Supabase recovery token single-use/24h semantics, block-until-verified
  enforcement — all verified in the be lane (PR #43, merged).
- OOS-1..OOS-4 per spec.

## Gap Analysis (fe)

No gaps. Every FE-observable AC-1..AC-6 and EDGE-1..EDGE-4 maps to at least one passing test
(most to both a unit contract-map test and an e2e behavior test). EDGE-5 is server-only (atomic
counter) and out of fe scope; the UI's `aria-busy` + disabled-on-submit guard against double-submit
is present in all forms. No tests added or modified by verify — the build engine's fe coverage was
complete and correct.

## Code Review (fe)

Reviewed `gh pr diff 44` against tech.md (Typed Contract Slot) and the merged backend DTOs.

| Finding | Severity | Note |
|---|---|---|
| Contract binding — reset body `{tokenHash, password}` | (none — correct) | `submitReset` posts exactly `{tokenHash, password}` to `/v1/identity/reset-password`; matches the merged `ResetPasswordRequest` Zod schema (`tokenHash: z.string().min(1)`, `password`). e2e asserts the exact body. |
| Contract binding — login/forgot statuses | (none — correct) | FE maps all backend statuses verbatim (`authenticated`/`invalid_credentials`/`email_unverified`/`locked` for login; `reset_email_sent`; `password_updated`/`expired_or_used`/`invalid`). Backend returns HTTP 200 for every business outcome, so the FE's `res.ok` gate correctly treats only transport/5xx faults as `error` — never shows a 401 as bad creds. |
| Anti-enumeration (AC-3 / EDGE-1) | (none — correct) | FE never branches messaging on account existence — unknown-email and wrong-password render the identical generic alert; forgot-password always advances to the identical neutral confirmation for any email. Asserted in both unit and e2e. No client-side enumeration oracle. |
| Tokens-only (no raw hex / font literals) | (none — correct) | grep over the fe diff (excluding tests) found zero raw `#rrggbb` colors or `font-family` literals; all styling via `var(--space-*)`, `var(--color-*)`, `var(--radius-*)`, `var(--pill-*)` tokens. |
| i18n (ka + en) | (none — correct) | All user-visible strings come from `lib/i18n/messages.ts`; full ka+en parity (catalog `satisfies Record<Locale, Record<string,string>>` + i18n.test.ts parity test). Components render both en and inline `lang="ka"` copy — no hardcoded literals in components. |
| a11y | (none — correct) | Real `<label htmlFor>` associations, `aria-describedby` for hints/errors, password show/hide is a real `<button>` with `aria-pressed` + accessible name, notices use `role="alert"`/`role="status"` and receive focus (`tabIndex=-1` + `requestAnimationFrame` focus). WCAG-AA intent met. |
| No secret leakage | (none — correct) | Recovery `token_hash` is forwarded server-side only (FE never holds a recovery session); password is sent over the request body to the backend and never logged/persisted client-side; no tokens written to URL beyond the path the email link supplies. |
| Behavior-over-snapshot e2e | (none — correct) | All e2e tests fill/click/assert observable DOM (roles, visible text, attributes) and stub the network via `page.route`; no snapshot/pixel assertions. Auto-retrying assertions + `waitForURL` — no sleeps. |
| ka rendering not asserted in e2e | advisory (no harm) | e2e asserts only the English strings; Georgian rendering is structurally guaranteed by the parity-checked catalog and components that render `t('ka', …)` inline, but no e2e directly asserts a Georgian string. Non-blocking — i18n.test.ts enforces catalog parity. |

No blocking findings. No product code modified by verify.

## Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | typecheck clean; `next build` ok (9 routes incl. /login, /forgot, /reset/[token]); `pnpm --filter @nanuna/web test` → 7 files / 59 tests passed (21 login_client); `run e2e` → 36 playwright tests passed (11 login, 5 forgot, 5 reset). |

## Failure Log (fe)

(none)

## Coverage Summary (fe)

- ACs covered (FE-observable): 6/6 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered (FE-observable): 4/4 (EDGE-1..EDGE-4 all passing); EDGE-5 is server-only (be lane).
- Required UI states: loading / error / empty / success all covered.
- i18n: ka+en parity enforced (catalog + i18n.test.ts).
- a11y: roles + accessible names asserted per interactive element.
- Code review: 0 blocking, 1 advisory (ka not asserted in e2e — no harm).
- Sensitivity: tech.md `sensitivity: true` → on green, fe PR merge is DEFERRED to the Security agent;
  verify emits advance(test→security).
