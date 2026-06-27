---
story_id: us_mother_login
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: true
---

# Independent design review — Mother login, session & password reset

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (successful login issues session) | yes — Proposed Approach §Login step 4; Invariants; §signInWithPassword | yes — Happy path "Verified mother, correct password ⇒ session…" | ok |
| AC-2 (refused until verified) | yes — Login step 3 (`email_confirmed_at IS NULL` pre-check); D-5 | yes — Failure modes "Unverified account, correct password ⇒ email_unverified" | ok |
| AC-3 (wrong password rejected, counts toward lockout, generic msg, audit) | yes — Login step 4 failure branch; generic-failure note | yes — Failure modes "Wrong password ⇒ generic invalid_credentials, counter incremented, login_failed" | ok |
| AC-4 (5 fails ⇒ 15-min lock, auto-unlock, counter reset, audit) | yes — Login steps 2 & 4; Invariants; `login_attempts` schema | yes — Boundary "5th ⇒ lock engages, login_locked once"; "After 15 minutes ⇒ auto-unlock" | ok |
| AC-5 (forgot-password single-use 24h token, invalidate prior, enqueue, audit) | yes — §Forgot password (`resetPasswordForEmail`, 24h, rotates prior) | yes — Happy path "Forgot-password for existing email ⇒ recovery token, prior invalidated, audit" | ok |
| AC-6 (valid token sets new password, clears lockout, audit) | yes — §Reset; Invariants (success/reset clears counter) | yes — Happy path "Valid recovery token + ≥8 password ⇒ hash replaced, token consumed, lockout cleared, audit" | ok |
| EDGE-1 (neutral forgot-password, no enumeration) | yes — §Forgot password anti-enumeration; ForgotPasswordResponse always neutral | yes — Failure modes "forgot-password for unknown ⇒ same neutral reset_email_sent" | ok |
| EDGE-2 (expired/used reset link) | yes — §Reset (Supabase recovery semantics; no password change) | yes — Boundary "Expired/used recovery token ⇒ expired_or_used, hash unchanged" | ok |
| EDGE-3 (correct password during lock still refused, lock not extended) | yes — Login step 2 (lock check before password); Invariants | yes — Boundary "Correct password during lock window ⇒ refused, lock not extended, no counter change" | ok |
| EDGE-4 (email case/whitespace normalization) | yes — Login normalize step; Zod `.trim().toLowerCase()`; Invariants | yes — Boundary "M@Example.com vs m@example.com resolve to same user" | ok |
| EDGE-5 (concurrent failed attempts near threshold) | yes — §Atomic lockout (`SELECT … FOR UPDATE`); Invariants | yes — Failure modes "N simultaneous wrong-password at threshold ⇒ lock at exactly 5 — concurrency test, real parallel transactions" | ok |

All 6 ACs and all 5 EDGEs are addressed in the design AND have a Test Charter scenario. No out-of-scope item is silently implemented.

## Findings

### F-1 (advisory · concurrency) — First-failure row creation not specified for the atomic path
The EDGE-5 defense reads/locks the `login_attempts` row with `SELECT … FOR UPDATE`, but the design
does not state what happens when **no row exists yet** (a user's very first failed attempt). A bare
`SELECT … FOR UPDATE` returns zero rows and locks nothing; two concurrent first-failures could both
`INSERT` and collide on the PK, or both insert `failed_count = 1` and lose an increment. The PK on
`user_id` plus an `INSERT … ON CONFLICT (user_id) DO UPDATE SET failed_count = login_attempts.failed_count + 1`
(upsert) inside the same transaction closes this. The "serializable transaction" framing partly
covers it, but the design simultaneously describes `FOR UPDATE` (pessimistic) — the row-creation path
should be made explicit so the implementer doesn't ship a read-then-insert that races on the first failure.
**Suggested fix:** state the atomic increment as an upsert (`INSERT … ON CONFLICT (user_id) DO UPDATE`)
or guarantee the `login_attempts` row is created at signup, so the `FOR UPDATE` lock target always exists.
**Ref:** AC-4 / EDGE-5 / §M+3 discipline

### F-2 (advisory · contract) — `retryAfterSeconds` source/derivation not pinned
`LoginResult.locked` carries `retryAfterSeconds: number`, but the contract does not state it is
derived as `locked_until - now()` (and the UX deliberately shows "about 15 minutes" with no live
timer). Leaving the derivation implicit risks a build that returns a static 900 vs an actual remaining
window, and the two could diverge across login attempts during the same lock. Minor — the field exists
and is typed; only its computation is unstated.
**Suggested fix:** note in Invariants that `retryAfterSeconds = ceil(locked_until - now())`, clamped ≥ 0.
**Ref:** AC-4 / EDGE-3

### F-3 (advisory · threat-model) — Enumeration-via-timing is named but not closed in the contract
RISK-2 correctly identifies that the unknown-email path (no row to lock, audit actor null) and the
wrong-password path (lock bookkeeping) differ in work and can leak account existence via response
timing — and routes it to Security. That is acceptable (it is genuinely a Security-stage lever), and
the §sensitivity flag is correctly `true`, so Security will run. Flagging only so the Security stage
does not treat the constant-time normalization as already-implemented; the design currently states it
as a recommendation ("normalized delay"), not a built control.
**Suggested fix:** none required to advance; ensure Security verifies the timing-normalization control
rather than assuming it.
**Ref:** §M+2 / RISK-2 / Q-2

## Verdict
pass — The contract is sound and fully covered: every AC and EDGE is addressed and has a Test Charter
scenario; the typed contract is complete with the failure shapes deliberately indistinguishable for
anti-enumeration; the EDGE-5 lockout-counter race is handled with a real row-lock + parallel-transaction
test (no §M+3.1–3.6 golden race applies here, correctly); schema/migration is ordered and reversible
(except the documented Supabase config steps); `login_attempts` is service-role-only RLS; idempotency
of the reset/lockout paths is stated. Sensitivity is correctly `true`. The three findings are advisory
and do not block. Advancing to dev.
