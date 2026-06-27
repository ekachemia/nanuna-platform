---
story_id: us_mother_signup
title: Mother signup with email verification
status: needs-design
phase: "§4 — Onboarding & profiles"
side: customer
service: identity
entities_touched: [USERS, EMAIL_VERIFICATION_TOKENS, NOTIFICATIONS, AUDIT_LOG]
state_machines_touched: ["USERS.email_verified_at (unverified → verified)"]
complexity: medium
created_at: 2026-06-26
epic: epic_accounts_identity
derived_from: [C1, C12]
---

# Mother signup with email verification

## User Story
As a **mother** (customer, self-service), I want to create an account with my email and a password
and verify my email address, so that I can securely access Nanuna to manage my children's profiles,
book services, and pay — knowing my (and my children's) sensitive data is behind a verified login.

## Context & Business Value
Signup is the front door to the entire mother-facing product (§4) and the act that mints the
`mother_id` tenant root every other entity scopes to (§3). Email verification establishes a
trusted contact channel before any sensitive child/health data is entered, and gates account use
until ownership of the email is proven.

## Acceptance Criteria

### AC-1: Successful signup creates an unverified account
**Given** no `USERS` row exists with email `m@example.com`
**When** the mother submits the signup form with a valid email and a password of ≥8 characters
**Then** a `USERS` row is created with `role = mother`, `password_hash` (bcrypt/argon2 — never plaintext), and `email_verified_at = NULL`;
**And** an `EMAIL_VERIFICATION_TOKENS` row is created (single-use, expires 24h from creation);
**And** a verification email is enqueued via `NOTIFICATIONS` (delivery owned by `us_email_verification`);
**And** an `AUDIT_LOG` `user.signup` event is written (actor = the new user; email recorded, password redacted, §M+2);
**And** the mother sees the "check your email" confirmation screen.

### AC-2: Verifying the email activates the account
**Given** a `USERS` row with `email_verified_at = NULL` and a valid, unexpired, unused `EMAIL_VERIFICATION_TOKENS` row
**When** the mother opens the verification link (GET) carrying that token
**Then** `USERS.email_verified_at` is set to the current timestamp (unverified → verified);
**And** the token is marked used (single-use);
**And** an `AUDIT_LOG` `user.email_verified` event is written;
**And** the mother sees a verification-success screen and can now log in.

### AC-3: Login is blocked until the email is verified
**Given** a `USERS` row with `email_verified_at = NULL`
**When** the mother attempts to log in with correct credentials
**Then** login is refused with a message that the email must be verified first, offering a "resend verification" action;
**And** no session is issued. *(Matches §4: account is usable only once verified.)*

### AC-4: Signup with an already-registered email is rejected explicitly
**Given** a `USERS` row already exists with email `m@example.com`
**When** someone submits the signup form with `m@example.com`
**Then** signup is rejected with an explicit "this email is already registered" message (see D-2);
**And** no second `USERS` row is created;
**And** no new verification token or email is generated for the existing account via this path.

### AC-5: Resend issues a fresh token and invalidates prior unused ones
**Given** an unverified `USERS` row
**When** the mother requests "resend verification"
**Then** a new single-use 24h `EMAIL_VERIFICATION_TOKENS` row is created, any prior unused tokens for that user are invalidated, and a new verification email is enqueued via `NOTIFICATIONS`.

### AC-6: Password is stored only as a salted hash
**Given** any signup
**When** the `USERS` row is persisted
**Then** only a salted one-way `password_hash` is stored; the plaintext password is never persisted or logged (redacted in `AUDIT_LOG`, §M+2).

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent signups with the same email (uniqueness race)
Two requests submit the same email simultaneously. A DB-level unique constraint on `USERS.email`
(case-insensitive) must ensure exactly one row is created; the loser receives the AC-4 rejection.
*(Not one of the §M+3 golden races — those govern visit/custody/booking — but the same
"enforce at the DB, not just in app code" discipline applies.)*

### EDGE-2: Expired verification link
Opening a link after its 24h TTL shows an "expired link" screen with a resend action; the account
stays unverified. No state change.

### EDGE-3: Reused / already-used verification link
Opening a single-use token a second time is idempotent: if the account is already verified, show a
neutral "already verified — please log in" screen; do not error and do not re-write `email_verified_at`.

### EDGE-4: Invalid / tampered token
An unknown or malformed token shows the generic "invalid or expired link" screen; no account is
revealed or changed.

### EDGE-5: Email-case and whitespace normalization
`M@Example.com ` and `m@example.com` are treated as the same address (trim + lowercase) for both
uniqueness and verification matching.

### EDGE-6: Abuse / rate of signup + resend
Repeated signup or resend requests for the same email/IP should be rate-limited to prevent email
bombing. (Threshold values deferred to tech/security; flagged here so it isn't forgotten.)

## Out of Scope

- **OOS-1: Password reset / forgot-password** — owned by `us_mother_login`.
- **OOS-2: Social / OAuth login (Google, Apple, etc.)** — v1 is email/password only.
- **OOS-3: Staff account signup** (`reception_admin`, `nanuna`) — owned by `us_staff_accounts`; staff are provisioned, not self-signed-up.
- **OOS-4: Reception creating a mother account on her behalf** — a separate desk flow; this story is mother self-service.
- **OOS-5: Two-factor authentication (2FA)** — not in v1.
- **OOS-6: Verification-email rendering/delivery internals** — owned by `us_email_verification` (notifications); this story only enqueues.

## Flat Screens

| Screen | Purpose |
|---|---|
| Signup form | Email + password (+ confirm) entry with inline validation |
| Email-already-registered notice | Explicit message + link to log in / reset (D-2) |
| Signup success / check-your-email | Confirmation the verification email was sent; offers resend |
| Resend verification | Re-trigger the verification email for an unverified account |
| Verification success | Confirms email verified; CTA to log in |
| Verification failed (expired/invalid) | "Link expired or invalid" with a resend action |

## Decisions log

### D-1: Verification token TTL & resend
**Chosen: 24h, single-use, resend allowed**

Rationale (per human): selected "24h, single-use, resend allowed (Recommended)".

Considered and rejected:
- 1h single-use — too tight; more resends for busy mothers.
- 72h single-use — longer-lived link, weaker security.
- No expiry — simplest but weakest security posture.

### D-2: Duplicate-email signup messaging
**Chosen: Explicit "email already registered"**

Rationale (per human): selected "Explicit 'email already registered'".

Considered and rejected:
- Generic anti-enumeration message (BA recommendation) — prevents account enumeration, which matters
  given Nanuna stores sensitive child/health data. The human accepted the enumeration tradeoff in
  favor of clearer UX. Logged as **Q-1** for the Security stage to revisit.

### D-3: Pre-verification access
**Chosen: Block login until verified**

Rationale (per human): selected "Block until verified (Recommended)". Aligns with §4 ("usable once verified").

Considered and rejected:
- Allow limited access with a nag — more conditional logic and contradicts §4 as written.

### D-4: Password policy
**Chosen: Minimum 8 characters, basic, hashed at rest**

Rationale (per human): selected "Min 8 chars, basic (Recommended)".

Considered and rejected:
- Min 12 + complexity — more signup friction.
- Min 8 + breached-password check — stronger but adds an external integration; can revisit later.

## Open Questions for Product

- **Q-1: Account enumeration via explicit duplicate-email message (D-2).** The explicit message
  reveals which emails have accounts. Given sensitive child/health data, the Security stage should
  confirm this is acceptable or switch to a generic message + "you already have an account" email.
- **Q-2: Transactional email provider.** Verification email delivery depends on the v1 email
  provider, which is undecided (§M+4) and will be chosen in `/sdlc-stack`.
