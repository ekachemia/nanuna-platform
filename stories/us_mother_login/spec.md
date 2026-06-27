---
story_id: us_mother_login
title: Mother login, session & password reset
status: needs-design
phase: "§4 — Onboarding & profiles"
side: customer
service: identity
entities_touched: [USERS, EMAIL_VERIFICATION_TOKENS, AUDIT_LOG]
state_machines_touched: ["USERS login lockout (active → temporarily_locked → active)"]
complexity: medium
created_at: 2026-06-26
epic: epic_accounts_identity
derived_from: [C1]
---

# Mother login, session & password reset

## User Story
As a **mother** (customer, self-service) with a verified account, I want to log in with my email
and password, stay in a session, and reset my password if I forget it, so that I can securely
return to Nanuna to manage my children's profiles, bookings, and wallet — without losing access
when I forget my credentials.

## Context & Business Value
Login is the recurring front door behind which all sensitive child/health data lives (§4, §3): it
resolves the authenticated principal and the `mother_id` tenant root every later read/write scopes
to (§3). A reliable forgotten-password path keeps mothers from being locked out of their own data,
and login lockout + audited security events (§M+2) protect those accounts against credential
guessing. This story consumes the verified-account contract minted by `us_mother_signup`.

## Acceptance Criteria

### AC-1: Successful login with verified credentials issues a session
**Given** a `USERS` row with `role = mother`, `email_verified_at NOT NULL`, and a matching password
**When** the mother submits the correct email and password
**Then** the submitted password is compared against the stored salted `password_hash` only (never plaintext, never logged, §M+2 / D-4);
**And** a session establishing the `mother_id` principal (§3) is issued (issuance mechanism is a tech decision — see Q-1);
**And** an `AUDIT_LOG` `user.login_succeeded` security event is written (actor = the user; password redacted, §M+2);
**And** the mother lands on her authenticated home.

### AC-2: Login is refused until the email is verified
**Given** a `USERS` row with `email_verified_at = NULL`
**When** the mother submits correct credentials
**Then** login is refused with a message that the email must be verified first, offering a "resend verification" action;
**And** no session is issued. *(Cross-ref `us_mother_signup` AC-3 and §4: account is usable only once verified.)*

### AC-3: Wrong password is rejected and counts toward lockout
**Given** a verified `USERS` row
**When** the mother submits the correct email but a wrong password
**Then** login is refused with a generic "invalid email or password" message;
**And** no session is issued;
**And** the failed attempt is recorded toward the lockout counter (AC-4);
**And** an `AUDIT_LOG` `user.login_failed` security event is written (§M+2).

### AC-4: Repeated failures trigger a temporary lockout that auto-unlocks
**Given** a verified `USERS` row that has reached **5** consecutive failed login attempts (D-1)
**When** any further login is attempted within the lockout window
**Then** login is refused as temporarily locked for **15 minutes** regardless of whether the password is correct;
**And** after the 15-minute window the account auto-unlocks with no operator action and the counter resets on the next success;
**And** an `AUDIT_LOG` `user.login_locked` security event is written (§M+2).

### AC-5: Forgot-password issues a single-use, time-limited reset token
**Given** the mother requests a password reset for her email
**When** the request is submitted
**Then** a single-use `EMAIL_VERIFICATION_TOKENS` row (reused for reset, D-3) is created with a 24h TTL;
**And** any prior unused reset tokens for that user are invalidated (D-3);
**And** a reset email is enqueued (delivery owned by notifications);
**And** an `AUDIT_LOG` `user.password_reset_requested` security event is written (§M+2).

### AC-6: Valid reset token sets a new password and clears lockout
**Given** a valid, unexpired, unused reset token
**When** the mother submits a new password (≥8 chars, per `us_mother_signup` D-4) via that token
**Then** `USERS.password_hash` is replaced with the salted hash of the new password (plaintext never stored/logged, §M+2);
**And** the token is marked used (single-use) and any other unused reset tokens are invalidated;
**And** any active lockout counter is cleared so the mother can log in immediately;
**And** an `AUDIT_LOG` `user.password_reset_completed` security event is written (§M+2).

## Edge Cases & Negative Scenarios

### EDGE-1: Forgot-password for a non-existent / unverified email
The forgot-password endpoint returns the same neutral "if an account exists, we've emailed a reset
link" response whether or not a matching `USERS` row exists, to avoid account enumeration. No token
or email is generated for a non-existent address.

### EDGE-2: Expired or already-used reset link
Opening a reset link past its 24h TTL, or a single-use token a second time, shows an "expired or
already-used link" screen with a "request a new link" action; `USERS.password_hash` is unchanged.

### EDGE-3: Login attempt during an active lockout with the correct password
Even a correct password is refused while the 15-minute lockout window is active (AC-4); the correct
attempt does not bypass the lock and does not extend it. *(Distinguishes a real lockout from a
counter that only blocks wrong passwords.)*

### EDGE-4: Email-case and whitespace normalization
`M@Example.com ` and `m@example.com` resolve to the same `USERS` row (trim + lowercase) for login,
lockout counting, and reset-token matching — consistent with `us_mother_signup` EDGE-5.

### EDGE-5: Concurrent failed attempts near the threshold
Several wrong-password requests arriving simultaneously must not let a mother exceed the threshold
silently or skip the lock — the lockout counter must be updated atomically so the lock engages at 5
even under concurrency. *(Not one of the §M+3 golden races — those govern visit/custody/booking —
but the same "enforce atomically, not in best-effort app code" discipline applies.)*

## Out of Scope

- **OOS-1: Signup + email verification** — owned by `us_mother_signup`; this story consumes the verified-account state.
- **OOS-2: Session issuance mechanism (JWT vs server-side session, token lifetime, refresh)** — a tech decision (Q-1), out of BA scope.
- **OOS-3: Social / OAuth login and 2FA** — not in v1 (mirrors `us_mother_signup` OOS).
- **OOS-4: Staff login / staff password reset** — staff accounts owned by `us_staff_accounts`; this story is mother self-service only.

## Flat Screens

| Screen | Purpose |
|---|---|
| Login form | Email + password entry with inline validation |
| Login error notice | Generic "invalid email or password" message (AC-3) |
| Account-locked notice | "Too many attempts — try again in ~15 min" (AC-4) |
| Verify-email-first notice | Login blocked until verified, with resend action (AC-2) |
| Forgot-password request | Enter email to request a reset link |
| Reset-link-sent confirmation | Neutral "if an account exists, we've emailed you" (EDGE-1) |
| Set-new-password form | Enter + confirm new password via reset token (AC-6) |
| Reset success | Confirms password changed; CTA to log in |
| Reset failed (expired/invalid) | "Link expired or already used" with request-new action (EDGE-2) |

## Decisions log

### D-1: Repeated-failure handling
**Chosen: Temporary lockout — 5 failures, 15-minute auto-unlock**

Rationale (per human): lock the account after 5 consecutive failed logins for 15 minutes, then
auto-unlock with no operator action. Balances brute-force protection against locking real mothers
out permanently.

Considered and rejected:
- Permanent lock requiring operator unlock — too much support burden for a self-service product.
- CAPTCHA-only throttling with no lock — weaker against scripted guessing.
- No lockout (rate-limit only) — insufficient for accounts guarding sensitive child/health data.

### D-2: Pre-verification login
**Chosen: Block login until verified**

Rationale (per human): consistent with §4 and `us_mother_signup` AC-3/D-3 — an account is usable
only once verified.

Considered and rejected:
- Allow limited access with a nag — contradicts §4 and adds conditional logic.

### D-3: Forgot-password token model
**Chosen: Emailed single-use token, 24h TTL, invalidates prior unused (reuses `EMAIL_VERIFICATION_TOKENS`)**

Rationale (per human): mirror the signup verification token model (`us_mother_signup` D-1) — single
emailed link, 24h expiry, single-use, and issuing a new one invalidates earlier unused tokens.
Reuses the `EMAIL_VERIFICATION_TOKENS` table rather than introducing a parallel table.

Considered and rejected:
- One-time numeric code (OTP) — extra UX surface; link is consistent with signup.
- No expiry / multi-use link — weaker security posture.

### D-4: Password comparison & redaction
**Chosen: Compare against salted hash only; never log the password**

Rationale (per human): the plaintext password is only ever compared to the stored salted
`password_hash` and is never persisted or logged; login success/failure, lockout, and reset are
written as `AUDIT_LOG` security events with the password redacted (§M+2). Consistent with
`us_mother_signup` D-4 / AC-6.

## Open Questions for Product

- **Q-1: Session issuance mechanism.** Whether v1 uses stateless JWTs or server-side sessions,
  plus token lifetime and refresh behavior, is a tech decision deferred to `/sdlc-tech` (the spec
  only requires that a session establishing the `mother_id` principal per §3 is issued on success).
- **Q-2: Lockout scope (per-account vs per-account+IP).** D-1 locks per account. Whether to also
  throttle per source IP to blunt distributed guessing should be confirmed at the Security stage.
- **Q-3: Transactional email provider.** Reset-email delivery depends on the v1 email provider,
  which is undecided (§M+4) and chosen in `/sdlc-stack` — mirrors `us_mother_signup` Q-2.
