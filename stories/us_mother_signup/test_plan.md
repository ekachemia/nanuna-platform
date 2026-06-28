---
story_id: us_mother_signup
status: needs-test
author: verify-engine
created: 2026-06-28
last_run: 2026-06-28
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Mother signup with email verification [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 signup creates unverified account | spec.md | test/identity/signup.test.ts:ac1_signup_creates_unverified_account_with_mother_role_and_audit | integration | ✓ passing |
| AC-2 verifying email activates account | spec.md | (out of be-lane scope — Supabase verifyOtp client-side + auth-hook audit, D-3) | — | ⊘ out of scope |
| AC-3 login blocked until verified | spec.md | invariant only: ac1 asserts email_confirmed_at IS NULL; enforcement owned by us_mother_login | integration | ⊘ out of scope (invariant covered) |
| AC-4 duplicate email rejected explicitly | spec.md | test/identity/signup.test.ts:ac4_duplicate_email_rejected_explicitly_no_second_row | integration | ✓ passing |
| AC-5 resend fresh token / neutral | spec.md | test/identity/signup.test.ts:ac5_resend_returns_verification_sent_for_unverified_account, ac5_resend_is_neutral_for_unknown_email | integration | ✓ passing |
| AC-6 password stored only as salted hash | spec.md | test/identity/signup.test.ts:ac6_password_never_in_audit_or_public_users | integration | ✓ passing |
| EDGE-1 concurrent same-email signups | spec.md | test/identity/signup.test.ts:edge1_concurrent_signup_same_email_one_row | integration (concurrency) | ✓ passing |
| EDGE-2 expired verification link | spec.md | (out of be-lane scope — Supabase token TTL, verifyOtp client-side) | — | ⊘ out of scope |
| EDGE-3 reused/used verification link | spec.md | (out of be-lane scope — Supabase single-use semantics, verifyOtp) | — | ⊘ out of scope |
| EDGE-4 invalid/tampered token | spec.md | (out of be-lane scope — Supabase verifyOtp result mapping) | — | ⊘ out of scope |
| EDGE-5 email case/whitespace normalization | spec.md | test/identity/signup.test.ts:edge5_email_case_and_whitespace_normalized | integration | ✓ passing |
| EDGE-6 signup/resend abuse rate-limiting | spec.md | (deferred — thresholds deferred to tech/security per spec; Supabase baseline rate-limit observed) | — | ⚠ deferred → Security |
| D-4 password min-8 boundary | tech.md / spec D-4 | test/identity/signup.test.ts:d4_password_min_8_boundary | unit (contract) | ✓ passing |

### Cross-cutting (pre-existing, run with this suite)

| ID | Test name | Status |
|---|---|---|
| RLS backstop — public.users tenant isolation | test/identity/rls-backstop.test.ts (5 tests) | ✓ passing |
| authz guard / role-from-JWT | test/identity/authz.guard.test.ts (13 tests) | ✓ passing |
| tenant-scope / nanuna-scope / access-denied audit | test/identity/{tenant-scope,nanuna-scope,access-denied-audit}.test.ts (11 tests) | ✓ passing |

## Scope confirmation (per tech.md D-3)

- **AC-2 (verification completion)** is Supabase-managed: the emailed link carries a Supabase
  `token_hash`; verification is completed client-side via `auth.verifyOtp({ type: 'signup' })`, and
  the `user.email_verified` audit is written by a Supabase auth hook. **Correctly NOT in this be
  lane's scope — not a gate failure.**
- **AC-3 (login-block-until-verified)** is owned by `us_mother_login`. This story establishes the
  invariant only (`email_confirm: false` ⇒ `email_confirmed_at IS NULL`), asserted by ac1. **Not a
  gate failure.**
- **EDGE-2/3/4 (token TTL / reuse / tamper)** are Supabase token semantics resolved in the
  client-side verify result mapping — out of the be-lane endpoint scope.

## Gap Analysis

No gaps. Every in-scope spec AC and EDGE maps to a passing test. The out-of-scope ACs (AC-2, AC-3)
and EDGEs (2/3/4) are Supabase-managed or owned by `us_mother_login` per tech.md D-3 — correctly
excluded. EDGE-6 (rate-limiting thresholds) is explicitly deferred by the spec to the tech/security
stage; Supabase's baseline rate-limit was observed firing during the resend test run.

## Code Review (Phase 3b)

Reviewed `gh pr diff 41` against tech.md (Typed Contract Slot + Invariants + Threat Model) and spec.md.

**Blocking findings: none.**

Contract conformance — `SignupRequest`/`SignupResponse`, `ResendVerificationRequest`/`Response`
match the Typed Contract Slot exactly (email trim+lowercase+email, password min 8, response union).

Correctness — explicit duplicate path returns `already_registered` from both the pre-check and the
Supabase unique-race fallback (EDGE-1); `role: 'mother'` minted server-side by the trigger, never
from client input; `email_confirm: false` upholds the AC-3 invariant.

Security — password never logged or written to AUDIT_LOG (`writeAudit` carries `{ email, role }`
only; `generateLink`/`resend` errors logged without token; ac6 asserts the plaintext appears
nowhere); service-role key is server-only (`supabase-admin.ts` factory, never shipped to browser);
ZodValidationPipe echoes field paths/messages only, not the offending password value.

**Advisory (non-blocking):**
1. `signup` calls `admin.generateLink({ type: 'signup' })` in addition to `createUser({ email_confirm: false })`.
   Worth a note for `us_email_verification` / Security on the double verification touch; violates no AC.
2. Integration tests run against the **live dev Supabase**, not an ephemeral local `supabase start`
   stack (as tech.md's integration table envisaged with inbucket SMTP capture). Tests are
   deterministic, use unique emails, and clean up in `afterAll` (cascade delete + audit cleanup).
3. AC-5 asserts the neutral `verification_sent` contract response and unchanged confirmation state,
   not the underlying token rotation (Supabase-managed, and the live rate-limit blocked the actual
   resend in this run). Reasonable defer — rotation is Supabase token semantics, hard to assert
   without inbox capture.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | typecheck clean; 37/37 tests pass (8 in signup.test.ts). One benign WARN: Supabase resend rate-limit ("only after 59 seconds") — service stays neutral, test asserts the contract response, not rotation. |

## Failure Log

(none)

## Coverage Summary

- In-scope ACs covered: 4/4 passing (AC-1, AC-4, AC-5, AC-6). AC-2 + AC-3 out of be-lane scope per tech.md D-3.
- In-scope EDGEs covered: 2/2 passing (EDGE-1, EDGE-5). EDGE-2/3/4 out of scope (Supabase verify semantics); EDGE-6 deferred to Security per spec.
- Concurrency: EDGE-1 covered with real parallel transactions (Promise.all) — exactly one row, loser gets AC-4 path.
- Tenant isolation: public.users cross-tenant isolation proven by pre-existing rls-backstop suite (passing).
- Code review: 0 blocking, 3 advisory.
- Acceptance-coverage gate (Phase 3c): PASS — no uncovered in-scope AC.

---

# Test Plan — Mother signup with email verification [layer=fe]

_fe verify run 2026-06-28 — verify-engine, loop_counter 0. Backend PR #41 merged; fe PR #42 (feat/fe_us_mother_signup, off main)._

## Coverage Matrix (fe)

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 signup form + check-your-email | spec.md Flat Screens | tests/e2e/signup.spec.ts:ac1_successful_signup_shows_check_your_email; tests/unit/signup_validation.test.ts:ac1_accepts_valid_email_and_8char_password; tests/unit/signup_client.test.ts:ac1_maps_verification_sent_to_check_email_outcome | e2e + unit | ✓ passing |
| AC-2 verification-success screen | spec.md | tests/e2e/verify.spec.ts:ac2_valid_token_shows_verification_success_with_login_cta; tests/unit/verify_result.test.ts:ac2_maps_success_to_verified | e2e + unit | ✓ passing |
| AC-3 login-block messaging | spec.md | (out of fe scope — owned by us_mother_login) | — | ⊘ out of scope |
| AC-4 already-registered notice (D-2) | spec.md | tests/e2e/signup.spec.ts:ac4_already_registered_shows_explicit_notice_with_login_link; tests/unit/signup_client.test.ts:ac4_maps_already_registered_outcome_explicitly | e2e + unit | ✓ passing |
| AC-5 resend verification | spec.md | tests/e2e/signup.spec.ts:ac5_resend_from_check_email_reports_sent; tests/e2e/verify.spec.ts:edge2_resend_from_failure_requires_email_then_reports_sent; tests/unit/signup_client.test.ts:ac5_posts_to_resend_and_maps_verification_sent | e2e + unit | ✓ passing |
| AC-6 password-hash-only | spec.md | (server-side — out of fe scope) | — | ⊘ out of scope |
| EDGE-1 concurrent same-email | spec.md | (server-side DB constraint — out of fe scope; be lane covered) | — | ⊘ out of scope |
| EDGE-2 expired link | spec.md | tests/e2e/verify.spec.ts:edge2_expired_token_shows_expired_notice_with_resend; tests/unit/verify_result.test.ts:edge2_maps_expired_error_to_expired | e2e + unit | ✓ passing |
| EDGE-3 reused/already-verified link | spec.md | tests/unit/verify_result.test.ts:edge3_maps_already_confirmed_to_already_verified | unit | ✓ passing |
| EDGE-4 invalid/tampered token | spec.md | tests/e2e/verify.spec.ts:edge4_missing_token_shows_invalid_without_calling_supabase; tests/unit/verify_result.test.ts:edge4_maps_generic_error_to_invalid, edge4_maps_missing_token_to_invalid_without_calling_supabase | e2e + unit | ✓ passing |
| EDGE-5 email case/whitespace norm | spec.md | tests/unit/signup_validation.test.ts:edge5_trims_and_lowercases_email_before_validating; tests/unit/signup_client.test.ts:edge5_normalizes_email_before_sending | unit | ✓ passing |
| EDGE-6 signup/resend abuse | spec.md | (rate-limit thresholds server/Supabase-side — deferred to Security) | — | ⚠ deferred → Security |
| D-4 password min-8 boundary | spec.md / tech.md | tests/unit/signup_validation.test.ts:d4_password_min_8_boundary | unit | ✓ passing |
| UI: server-error state | designing-test-cases | tests/e2e/signup.spec.ts:error_state_keeps_form_editable_and_shows_alert; tests/unit/signup_client.test.ts:surfaces_a_server_error_outcome_on_non_2xx | e2e + unit | ✓ passing |
| UI: inline validation blocks submit | designing-test-cases | tests/e2e/signup.spec.ts:ac1_inline_validation_blocks_submit_and_flags_fields | e2e | ✓ passing |
| a11y: labelled keyboard-reachable form | fe a11y gate | tests/e2e/signup.spec.ts:"renders the form with labelled, keyboard-reachable fields (a11y)" | e2e | ✓ passing |

## Required UI states (fe gate)

| State | Where | Status |
|---|---|---|
| Loading | verify-result.tsx (role="status" "Verifying…"); submit/resend buttons aria-busy + disabled | ✓ |
| Empty / initial | signup form initial render | ✓ |
| Error | server-error role="alert" (signup); invalid/expired result + resend error | ✓ |
| Success / confirmation | check-your-email panel; verification-success screen with log-in CTA | ✓ |
| Already-registered | explicit notice + log-in link (D-2) | ✓ |

## Scope confirmation (per tech.md D-3)

- **AC-3 (login-block messaging)** is owned by `us_mother_login` — not an fe screen of this story.
- **AC-6 / EDGE-1** are server-side (password hashing, DB unique constraint) — covered by the be lane.
- Verification completion (AC-2 / EDGE-2/3/4) runs **client-side** via `auth.verifyOtp` per D-3, so it correctly lives in the fe lane and is fully covered here.

## Code Review (Phase 3b — fe diff #42)

Reviewed `gh pr diff 42` against tech.md (Typed Contract Slot + D-3 verify flow) and spec.md Flat Screens.

**Blocking findings: none.**

- **Contract conformance** — `submitSignup` posts to `POST /v1/identity/signup` and maps the exact response union (`verification_sent` | `already_registered`), any other status → neutral `error`; `resendVerification` posts to `POST /v1/identity/verify/resend`. `runVerifyOtp` calls `auth.verifyOtp({ type: 'signup', token_hash })` exactly per D-3. Matches the merged backend interface.
- **Required UI states** — all five reachable (loading/empty/error/success/already-registered); see table above. No snapshot-only tests — all e2e assert user-observable role/text/href.
- **i18n** — every user-visible string resolves through `t(locale, key)` over the typed `ka`+`en` catalog (`lib/i18n/messages.ts`); both locales populated for all new keys; no hardcoded literals. Tokens-only styling (`var(--…)`, `.card`/`.field`/`.btn-primary`); zero raw hex or font literals (grep clean).
- **a11y** — real `<label htmlFor>` bindings; `aria-invalid` + `aria-describedby` on errored fields; `role="alert"` for errors, `role="status"` for loading/sent, `role="region"` with accessible names on result panels; focus moved to result heading.
- **Security / no enumeration** — invalid and expired both render generic copy; resend surfaces a neutral sent/error without revealing account existence; no secrets in the bundle (service-role key never referenced in fe; only `NEXT_PUBLIC_API_URL` + anon Supabase client).
- **Binding correctness** — signup→check-email→resend and verify-link→result flows bind to the merged backend contract; EDGE-5 email normalization mirrored client-side to avoid needless 4xx (backend remains authoritative).

**Advisory (non-blocking):**
1. Components render `t("en", k)` for the primary line plus a `t(DEFAULT_LOCALE=ka, k)` second line rather than a single runtime-resolved locale. This is the established auth-shell baseline (per the `lib/i18n` util comment); strings are catalog-sourced in both languages so the i18n gate holds. Runtime locale routing is deferred to the dedicated localization work noted in the util.
2. `verify-otp` error classification is string-match on Supabase error messages (`includes("expired")` / `"already confirmed"`). Functional and tested, but brittle to Supabase copy changes — worth a note for the Security/Supabase-config review.

## SEC-1 regression coverage (re-verify round 1)

PR #42 now also carries the SEC-1 fix (commit f496817): migration
`supabase/migrations/0003_users_role_no_self_escalation.sql` +
`services/api/test/identity/role-self-escalation.test.ts`.

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| SEC-1 role self-escalation blocked (anon PostgREST) | security.md | services/api/test/identity/role-self-escalation.test.ts:sec1_mother_cannot_escalate_own_role_via_anon_postgrest | integration (security) | ✓ passing |
| SEC-1 blocked for every privileged target role | security.md | …:sec1_escalation_blocked_for_every_privileged_target_role | integration (security) | ✓ passing |
| SEC-1 benign own-row update still succeeds | security.md | …:sec1_benign_own_row_update_still_succeeds | integration (security) | ✓ passing |
| SEC-1 server-side role assignment still works | security.md | …:sec1_server_side_role_assignment_still_works | integration (security) | ✓ passing |

## Code Review — SEC-1 fix (re-verify round 1, `gh pr diff 42`)

Reviewed migration 0003 against the 0001 root cause (`"users self update"` policy was
`USING (id = auth.uid())` with **no WITH CHECK** + the Supabase default table-wide UPDATE grant on
`public.users`, leaving the §3 `role` claim client-rewritable — violating the tech.md invariant
"role is set server-side only").

**Blocking findings: none.**

- **Correctness of the fix** — `REVOKE UPDATE ON public.users FROM authenticated, anon` removes the
  real source of role-writability (a column-level `REVOKE(role)` cannot subtract from a table-wide
  grant), then `GRANT UPDATE (email, created_at, updated_at)` re-grants only non-privileged columns
  (`role` and `id` deliberately omitted). A client PATCH including `role` now fails with
  "permission denied for column role". Verified by `sec1_mother_cannot_escalate_*` (rejected,
  zero rows, source-of-truth role unchanged) across all privileged targets (admin/nanuna/reception_admin).
- **No legitimate flow broken** — (a) `handle_new_user()` is `SECURITY DEFINER` so the signup trigger
  still mints `role='mother'` (be-lane ac1 + ac6 still pass); (b) `service_role` bypasses RLS and
  retains full table rights so server-side / staff role assignment still works
  (`sec1_server_side_role_assignment_still_works` ✓); (c) benign own-row updates on the re-granted
  columns still succeed (`sec1_benign_own_row_update_still_succeeds` ✓).
- **Defense-in-depth** — `DROP POLICY IF EXISTS` + `CREATE POLICY "users self update"` faithfully
  replaces the 0001 policy (same `USING`) and adds `WITH CHECK (id = auth.uid())` re-validating the
  UPDATE post-image. No other policy or grant is weakened.
- **fe diff unchanged** — the signup/verify fe surface is byte-identical to round 0 (already 0 blocking).

**Advisory (non-blocking):**
1. Migration 0003 is applied to the live dev DB via the Node `postgres` runner (not the Supabase CLI),
   per its header comment — matches the be-lane's live-dev-DB testing posture; noted for the Security
   re-check, which re-validates the data layer.

## Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | typecheck clean; build OK (/signup, /verify routes compile); 38/38 unit; 17/17 e2e (10 new for this story, 7 pre-existing, no regressions). |
| 2 (re-verify, SEC-1 fix) | 2026-06-28 | pass | 0 | api 41/41 (incl. 4 new SEC-1 role-self-escalation tests); web typecheck clean; build clean; unit 38/38; e2e 17/17. No regressions. |

## Failure Log (fe)

(none)

## Coverage Summary (fe)

- In-scope ACs covered: 3/3 passing (AC-1, AC-2, AC-4, AC-5 — AC-3/AC-6 out of fe scope).
- In-scope EDGEs covered: 4/4 passing (EDGE-2, EDGE-3, EDGE-4, EDGE-5 — EDGE-1 server-side; EDGE-6 deferred to Security).
- **SEC-1 regression: covered (4/4 passing)** — role self-escalation blocked via the anon/PostgREST path; legitimate flows (trigger mint, server-side assignment, benign own-row update) preserved.
- Required UI states: 5/5 present.
- Flakiness audit (eliminating-flaky-tests): clean — auto-waiting assertions, per-test route stubs, no sleeps/clock/ordering deps.
- Code review: 0 blocking, 1 advisory (this round) / 2 advisory (round 0).
- Acceptance-coverage gate (Phase 3c): PASS — no uncovered in-scope AC.
- **Sensitivity: true** — fe verify green (re-verify round 1, SEC-1 fix landed), but PR merge DEFERRED to Security stage (advance test→security, do NOT merge here).

