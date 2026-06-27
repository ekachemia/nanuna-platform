---
story_id: us_mother_login
status: draft
author: tech-architect
created: 2026-06-26
services:
  - identity
sensitivity: true
verdict: ready
complexity: medium
services_modified: [identity]
services_read: []
service_description_review_needed: yes
---

# Tech Design — Mother login, session & password reset

## Summary

Login, session, and password reset are realized on **Supabase Auth (GoTrue)** — the same managed
auth layer `us_mother_signup` established. Sign-in is `auth.signInWithPassword`, which returns a
JWT session carrying `role` (from `app_metadata`) and `sub` (= `mother_id` tenant root, §3); the
contract for *consuming* that session is owned by `us_role_access_control`. Two things GoTrue does
**not** give us out of the box are designed here in our own schema: (1) the **block-until-verified**
gate (AC-2) — enforced server-side by rejecting sign-in when `auth.users.email_confirmed_at IS NULL`
before the session leaks to the client; and (2) the **account lockout** (AC-4: 5 fails / 15-min
auto-unlock) — implemented concretely as a **`login_attempts` counter table** updated atomically
under a row lock, since GoTrue's built-in throttle is per-IP and not the per-account lockout the
spec requires. Password reset uses Supabase `resetPasswordForEmail` (single-use, 24h TTL, Resend
SMTP), which on completion clears the lockout (AC-6). Every login success/failure, lockout, and
reset step writes an `AUDIT_LOG` security event with the password redacted (§M+2).

Key tradeoff (inherited from `us_mother_signup` D-4 / RISK-2): the spec's `EMAIL_VERIFICATION_TOKENS`
table for reset tokens is **not** created — Supabase manages recovery tokens — and the spec's
"counter on `USERS`" lockout is realized as a dedicated `login_attempts` table so concurrent failures
lock atomically (EDGE-5).

## Proposed Approach

- **NestJS `identity` module** exposes the login / forgot-password / reset endpoints. It calls
  Supabase via the public anon client for `signInWithPassword` and the server-side **admin client**
  (service-role key) for the verified-state pre-check, lockout bookkeeping, and reset-token issuance.
- **Login** (`POST /v1/identity/login`): normalize email (trim + lowercase, EDGE-4). Then, in **one
  serializable transaction** keyed on the user row:
  1. Look up `public.users` by normalized email + read/lock the `login_attempts` row.
  2. **Lockout check (AC-4 / EDGE-3):** if `locked_until > now()`, refuse as *temporarily locked*
     **before** any password check — a correct password during the window is still refused and does
     not extend the lock. Write `AUDIT_LOG user.login_locked` only on the transition into lock (not
     on every attempt during the window).
  3. **Verified check (AC-2):** if `auth.users.email_confirmed_at IS NULL`, refuse with the
     "verify first" result + a resend affordance; issue **no** session.
  4. Call Supabase `auth.signInWithPassword`. On **success** (AC-1): reset `failed_count = 0`,
     clear `locked_until`, write `AUDIT_LOG user.login_succeeded`, return the session (role + sub).
     On **failure** (AC-3, wrong password): increment `failed_count`; if it reaches **5** set
     `locked_until = now() + interval '15 min'` and write `user.login_locked`; always write
     `AUDIT_LOG user.login_failed`; return the **generic** "invalid email or password" result.
  - The generic-failure result is identical for *unknown email* and *wrong password* (anti-enumeration);
    for an unknown email there is no row to lock, so we return the same generic message without DB write
    beyond the audit row (actor null).
- **Atomic lockout (EDGE-5):** the `login_attempts` row is read with `SELECT … FOR UPDATE` inside the
  login transaction so simultaneous wrong-password requests serialize — the lock engages at exactly 5,
  never silently skipped or overshot. Tested with real parallel transactions.
- **Forgot password** (`POST /v1/identity/forgot-password`): call Supabase
  `auth.resetPasswordForEmail(email, { redirectTo })`. Supabase issues a single-use recovery token
  (24h TTL), rotating/invalidating any prior unused one (D-3), and sends the email via Resend SMTP.
  **Anti-enumeration (EDGE-1):** the endpoint **always** returns the neutral
  `{ status: 'reset_email_sent' }` whether or not the email exists; for a non-existent address
  Supabase generates no token/email. Write `AUDIT_LOG user.password_reset_requested` only when a
  matching user exists (actor = that user).
- **Reset** (the `/reset/:token` screen): the emailed link carries a Supabase recovery `token_hash`;
  the client calls `auth.verifyOtp({ type: 'recovery', token_hash })` to obtain a short-lived
  recovery session, then `POST /v1/identity/reset-password` with the new password. The server
  validates min-8 (inherited `us_mother_signup` D-4), calls `auth.admin.updateUserById` (or
  `auth.updateUser` on the recovery session) to set the new hash, **clears the lockout**
  (`failed_count = 0`, `locked_until = NULL`) so the mother can log in immediately (AC-6), and writes
  `AUDIT_LOG user.password_reset_completed`. Single-use + 24h are Supabase recovery-token semantics;
  an expired/used token yields the EDGE-2 "expired or already used" result and **no** password change.
- **Drizzle** models the new `login_attempts` table; the table, its index, and RLS (service-role only)
  are emitted as SQL into `supabase/migrations/`. `public.users` and `audit_log` already exist
  (created by `us_mother_signup`).

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/identity/login
export const LoginRequest = z.object({
  email: z.string().email().transform((e) => e.trim().toLowerCase()),
  password: z.string().min(1), // length policy lives at signup/reset; login compares only
});
export type LoginRequest = z.infer<typeof LoginRequest>;

// Discriminated result — the failure shapes are deliberately indistinguishable in HTTP terms
// (same 401 + generic body) for wrong-password vs unknown-email (anti-enumeration, AC-3).
export type LoginResult =
  | { status: 'authenticated'; session: AuthSession }          // AC-1
  | { status: 'invalid_credentials' }                          // AC-3 (also unknown email)
  | { status: 'email_unverified'; canResend: true }            // AC-2
  | { status: 'locked'; retryAfterSeconds: number };           // AC-4 / EDGE-3

export interface AuthSession {
  accessToken: string;   // Supabase JWT: carries app_metadata.role + sub (= mother_id)
  refreshToken: string;
  expiresAt: number;
  user: { id: string; email: string; role: AppRole };
}
export type AppRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';

// POST /v1/identity/forgot-password — ALWAYS neutral (EDGE-1)
export const ForgotPasswordRequest = z.object({
  email: z.string().email().transform((e) => e.trim().toLowerCase()),
});
export interface ForgotPasswordResponse { status: 'reset_email_sent'; } // identical for any email

// Recovery completed client-side against Supabase with the emailed token_hash:
export interface VerifyRecoveryParams { type: 'recovery'; token_hash: string; }

// POST /v1/identity/reset-password (called with a recovery session)
export const ResetPasswordRequest = z.object({
  password: z.string().min(8), // inherited us_mother_signup D-4
});
export type ResetResult =
  | { status: 'password_updated' }                 // AC-6
  | { status: 'expired_or_used' }                  // EDGE-2
  | { status: 'invalid' };
```

### Invariants

- Email is matched normalized (trim + lowercase) for login, lockout counting, and reset
  (EDGE-4), consistent with `us_mother_signup` EDGE-5.
- A session is issued **only** when credentials are valid **and** `email_confirmed_at IS NOT NULL`
  (AC-1, AC-2); an unverified or wrong-credential request never yields a session.
- The session principal carries `role` (from JWT `app_metadata`) and `sub` (= `mother_id` tenant
  root, §3) — consumed by `us_role_access_control`; this story only mints it.
- Lockout engages at **exactly 5** consecutive failures and refuses for **15 minutes**, including a
  correct password during the window (AC-4 / EDGE-3); it auto-unlocks with no operator action.
- The lockout counter is updated **atomically** under a row lock so concurrent failures cannot skip
  or overshoot the threshold (EDGE-5).
- A successful login or a completed reset **clears** the lockout counter and `locked_until` (AC-4,
  AC-6).
- Plaintext password is only ever passed to Supabase for comparison/setting; never persisted by us,
  never logged, never written to `AUDIT_LOG` (D-4 / §M+2).
- Reset tokens are single-use with a 24h TTL; an expired/used token changes no password (EDGE-2);
  forgot-password is neutral and never reveals account existence (EDGE-1).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.login_attempts` | add | Per-user lockout counter (AC-4 / EDGE-5). One row per `user_id`. |
| `public.users` | (existing) | Created by `us_mother_signup`; read only here. |
| `public.audit_log` | (existing) | Created by `us_mother_signup`; appended to here. |
| `auth.users` | (managed) | Supabase-owned; `email_confirmed_at` read for AC-2; recovery tokens Supabase-managed. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| login_attempts | user_id | uuid | no | — | PK; FK → `public.users.id` ON DELETE CASCADE |
| login_attempts | failed_count | int | no | 0 | consecutive failures since last success/reset |
| login_attempts | locked_until | timestamptz | yes | — | non-null + future ⇒ locked (AC-4); auto-unlocks when `now() > locked_until` |
| login_attempts | last_failed_at | timestamptz | yes | — | diagnostics / future per-IP tuning (Q-2) |
| login_attempts | updated_at | timestamptz | no | now() | |

> No new `AUDIT_LOG` columns — reuses the table from `us_mother_signup` with new `action` values
> (`user.login_succeeded`, `user.login_failed`, `user.login_locked`, `user.password_reset_requested`,
> `user.password_reset_completed`).

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| login_attempts | user_id | unique (PK) | one counter row per user; lookup + lock target |
| login_attempts | locked_until | btree (partial: `WHERE locked_until IS NOT NULL`) | cheap "currently locked" scans / future cleanup |

### Migration steps

1. `CREATE TABLE public.login_attempts (...)` with FK to `public.users` (cascade) — reversible: `DROP TABLE`.
2. Partial index on `locked_until` — reversible: `DROP INDEX`.
3. Enable RLS on `public.login_attempts`: **no client access** (service-role only — never read/written
   from the browser). — reversible: disable RLS / drop policies.
4. Supabase project config (not a migration): recovery-token TTL = 24h; custom SMTP = Resend (already
   set by `us_mother_signup`); confirm GoTrue per-IP rate-limit left enabled as defense-in-depth on
   top of our per-account lockout. — reversible via dashboard.

## Test Charter

### Happy path
- Verified mother, correct password ⇒ session issued carrying `role=mother` + `sub`,
  `failed_count` reset to 0, `AUDIT_LOG user.login_succeeded` written (password redacted), lands on home. (AC-1)
- Forgot-password for an existing verified email ⇒ Supabase recovery token issued (24h, single-use),
  prior unused token invalidated, email enqueued via Resend, `AUDIT_LOG user.password_reset_requested`,
  neutral `reset_email_sent` response. (AC-5)
- Valid recovery token + new ≥8-char password ⇒ password hash replaced, token consumed, lockout
  cleared, `AUDIT_LOG user.password_reset_completed`, result `password_updated`. (AC-6)

### Boundary / edge cases
- Email normalization: `M@Example.com ` and `m@example.com` resolve to the same user for login,
  lockout counting, and reset matching. (EDGE-4)
- Failure count boundary: 4 failures ⇒ still attemptable; the 5th ⇒ lock engages and
  `user.login_locked` written exactly once. (AC-4)
- Correct password during an active lock window ⇒ refused as `locked`, lock not extended, no session,
  no counter change. (EDGE-3)
- After 15 minutes ⇒ next attempt is evaluated normally; a correct password succeeds and resets the
  counter (auto-unlock, no operator action). (AC-4)
- New password exactly 8 chars passes; 7 chars rejected with a field error on reset. (AC-6, inherited D-4)
- Expired (>24h) or already-used recovery token ⇒ result `expired_or_used`, `password_hash` unchanged. (EDGE-2)

### Failure modes
- Wrong password on a verified account ⇒ generic `invalid_credentials`, no session, counter
  incremented, `AUDIT_LOG user.login_failed`. (AC-3)
- Unknown email ⇒ **same** generic `invalid_credentials` (indistinguishable from wrong password), no
  session; forgot-password for unknown/unverified email ⇒ **same** neutral `reset_email_sent`, no
  token/email generated. (AC-3, EDGE-1 — anti-enumeration)
- Unverified account, correct password ⇒ `email_unverified` with resend affordance, no session. (AC-2)
- **Concurrency:** N simultaneous wrong-password requests at the threshold ⇒ the lock engages at
  exactly 5; the counter never skips past or fails to lock. (EDGE-5) — **concurrency test with real
  parallel transactions** (`SELECT … FOR UPDATE`).
- Password never appears in logs or `AUDIT_LOG` (redaction assertion across login, lockout, reset). (D-4, §M+2)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase Auth (GoTrue) | real (local `supabase start`) | signInWithPassword / resetPasswordForEmail / verifyOtp(recovery) against local stack |
| Resend (SMTP) | stub / contract | assert reset email enqueued via local inbucket SMTP; don't hit Resend |
| login_attempts table | real | counter increments, lock window, auto-unlock, atomic concurrent failures |
| Postgres row lock | real | `FOR UPDATE` serializes concurrent failed attempts (EDGE-5) |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Mother credentials (password — Supabase-hashed), the issued session/JWT (grants `mother_id` tenant
  access), recovery tokens, email (PII), the `role` claim.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Credential stuffing / brute force | high | high | Per-account lockout (5 / 15 min, AC-4) + GoTrue per-IP throttle; atomic counter (EDGE-5) |
| Account enumeration via login error or forgot-password | med | med | Generic `invalid_credentials` for unknown-email vs wrong-password (AC-3); neutral `reset_email_sent` (EDGE-1); avoid timing side-channels |
| Lockout bypass via concurrent requests | med | high | `SELECT … FOR UPDATE` serializes counter updates; lock engages at exactly 5 (EDGE-5) |
| Lockout-as-DoS (attacker locks a victim out) | med | low | Auto-unlock after 15 min (no permanent lock, D-1); reset path clears lock (AC-6); per-IP throttle as Q-2 follow-up |
| Reset-token interception / replay | low | med | Single-use, 24h TTL, HTTPS-only links (Supabase recovery semantics) |
| Pre-verification access | low | high | Block-until-verified before any session is issued (AC-2) |
| Password leakage in logs/audit | low | high | Password never logged or written to `AUDIT_LOG`; only passed to Supabase (D-4) |
| Privilege escalation via stale role in session | low | high | Role is read from JWT each request by `us_role_access_control`; mid-session role change handled there (EDGE-5 of that story) |

### Controls required
- Per-account lockout (atomic) + GoTrue per-IP rate-limit on login and forgot-password.
- Service-role key server-side only (never shipped to the browser).
- RLS on `login_attempts` (service-role only); `audit_log` service-role-only (from `us_mother_signup`).
- Generic credential-error + neutral forgot-password responses; no enumeration oracle.
- Password redaction in all log/audit paths.

## Risks

### RISK-1 (med): Lockout-as-denial-of-service
A per-account lock (D-1) lets an attacker who knows a victim's email lock them out by burning 5
failures. Blast radius: a single mother temporarily (15 min). Mitigation: auto-unlock (no permanent
lock), reset clears the lock (AC-6); **Q-2** (per-account+IP scoping) is the Security-stage lever to
blunt distributed abuse. Non-blocking (verdict ready).

### RISK-2 (med): Enumeration via response timing
Even with identical messages, a different code path for "unknown email" (no row to lock) vs
"wrong password" (lock bookkeeping) could leak via response timing. Blast radius: privacy. Mitigation:
keep both paths constant-time-ish (do the audit write + a normalized delay on the unknown-email path);
flag for the Security stage (ties to `us_mother_signup` RISK-1 / Q-1).

### RISK-3 (med): Domain-doc deviation — login_attempts + Supabase recovery tokens
§M models lockout as state on `USERS` and reset via `EMAIL_VERIFICATION_TOKENS`. This design uses a
dedicated `login_attempts` table (for atomic concurrent counting) and Supabase-managed recovery
tokens (inherited `us_mother_signup` D-4 / RISK-2). Blast radius: §M schema + the spec's stated
table reuse. Mitigation: documented here (D-2/D-3); recommend the same human-approved
`business_logic.md` §M reconciliation note already raised by `us_mother_signup`. Non-blocking.

## Non-Functional Requirements
- **NFR-1**: Login endpoint p95 < 400ms (single indexed lookup + one Supabase auth call); the
  `FOR UPDATE` window is per-user and short.
- **NFR-2**: Lockout window is 15 minutes; auto-unlock requires no scheduled job (evaluated lazily on
  the next attempt via `locked_until > now()`).
- **NFR-3**: Reset link valid 24h; token single-use.

## Dependencies
- **DEP-1**: `us_mother_signup` merged — `public.users`, `audit_log`, the `user_role` enum, and the
  Supabase Auth + Resend SMTP config must exist before this works end-to-end.
- **DEP-2**: Supabase project config: recovery-token TTL = 24h; custom SMTP = Resend (set at signup);
  GoTrue per-IP rate-limit enabled as defense-in-depth.
- **DEP-3**: `us_role_access_control` owns *consuming* the issued session (role + tenant scope); this
  story only mints it. Reset/forgot emails' rendering depends on the notifications/Resend stack.

## Decisions Log

### D-1 (inherited): Authentication mechanism — Supabase Auth (GoTrue)
Inherited from `us_mother_signup` D-1 and the locked architecture: ONE NestJS app, auth on Supabase
Auth; `signInWithPassword` / `resetPasswordForEmail` rather than hand-rolled crypto. Considered and
rejected: custom NestJS+Drizzle credential check (we'd own all security).

### D-2: Lockout realization — dedicated `login_attempts` table, atomic under row lock
**Chosen: per-user `login_attempts` row, `SELECT … FOR UPDATE`, 5 fails / 15-min auto-unlock**
Rationale: the spec (D-1) requires per-account lockout at exactly 5 even under concurrency (EDGE-5);
GoTrue's built-in throttle is per-IP, not per-account, so a dedicated counter is needed, and a row
lock makes the increment atomic. A separate table (vs a column on `users`) keeps the hot auth-failure
write off the `users` row and isolates RLS (service-role only).
Considered and rejected: counter column on `public.users` (mixes auth-failure churn into the profile
row; the spec named `USERS` but the architecture splits auth state out); rely on GoTrue rate-limit
alone (per-IP, not the per-account lock AC-4 specifies).

### D-3 (inherited): Reset-token model — Supabase recovery tokens
**Chosen: Supabase `resetPasswordForEmail` (single-use, 24h, Resend SMTP)**
Rationale: mirrors the signup verification-token model and reuses the managed token lifecycle the
spec's D-3 asked for (single-use, 24h, invalidates prior unused) — Supabase manages it, so the spec's
`EMAIL_VERIFICATION_TOKENS` table is not created (inherited `us_mother_signup` D-4).
Considered and rejected: our own reset-token table (re-implements what GoTrue already does); OTP code
(extra UX surface, inconsistent with signup).

### D-4 (inherited): Session issuance — Supabase JWT (answers spec Q-1)
**Chosen: stateless Supabase JWT carrying `role` (app_metadata) + `sub` (= mother_id)**
Rationale: GoTrue issues a JWT + refresh token; `us_role_access_control` reads `role`+`sub` from it
each request. No server-side session store needed for v1. "Remember me" is **not** in v1 (ux Q-4)
unless surfaced later. Considered and rejected: server-side session table (more state; unnecessary
given the chosen platform).

### D-5: Block-until-verified enforced server-side before session leak
**Chosen: reject sign-in when `email_confirmed_at IS NULL` before returning any session (AC-2)**
Rationale: §4 / `us_mother_signup` AC-3 — an account is usable only once verified; the gate must run
server-side so no token escapes for an unverified account. Considered and rejected: relying on
client-side checks (bypassable).

## Challenges back to BA
(none — verdict: ready. Carried-forward, non-blocking: Q-2 lockout scope per-account vs +IP → Security
(RISK-1); enumeration timing → Security (RISK-2); the §M reconciliation note (login_attempts +
Supabase recovery tokens) recommended for human approval, shared with `us_mother_signup`.)
