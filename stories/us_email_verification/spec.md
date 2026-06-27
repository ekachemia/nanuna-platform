---
story_id: us_email_verification
title: Send account verification email
status: needs-design
phase: "§4 — Onboarding & profiles"
side: system
service: notifications
entities_touched: [NOTIFICATIONS, AUDIT_LOG]
state_machines_touched: ["NOTIFICATIONS.status (queued → sent | failed)"]
complexity: small
created_at: 2026-06-26
epic: epic_notifications
derived_from: [C12]
---

# Send account verification email

## User Story
As **Nanuna's notification system** (event-driven, no human actor), I want to send the account
verification email when a new mother signs up, so that she receives the link that proves ownership
of her email and unlocks her account — and so that every send is recorded for support and audit.

## Context & Business Value
Email is the **only** notification channel in v1 (§M+4): "Email verification, booking
confirmations/reminders, and settlement receipts." This story owns the *delivery* half of the
signup flow — `us_mother_signup` (identity) mints the `EMAIL_VERIFICATION_TOKENS` row and enqueues
the request; **this story actually renders and sends the email** carrying the verification link
that `us_mother_signup` AC-2 consumes. Without a delivered email no mother can verify, and §4 gates
account use on verification. Every send is logged in `NOTIFICATIONS` (§M, the sent-email log) so
support can confirm "did the email go out?" and so the audit trail (§M+2) is complete.

## Acceptance Criteria

### AC-1: Signup signal triggers a verification email
**Given** identity has created an unverified mother account and published `identity.user.signed_up` (payload `user_id`, `email`)
**When** the notification system consumes that event
**Then** it renders the verification email (containing the single-use, 24h link backed by the `EMAIL_VERIFICATION_TOKENS` row minted by `us_mother_signup`) and submits it to the email provider for delivery to the mother's `email`;
**And** a `NOTIFICATIONS` row is created (`kind = email_verification`, `mother_id`, `to_email`, `status`, `sent_at`);
**And** the link in the body is exactly the one `us_mother_signup` AC-2 consumes (this story does not invent its own token).

### AC-2: Successful send is recorded as sent
**Given** the email provider accepts the message for delivery
**When** the send returns success
**Then** the `NOTIFICATIONS` row is marked `status = sent` with `sent_at` set to the send timestamp;
**And** an `AUDIT_LOG` entry is written for the send (actor = system; `entity = NOTIFICATIONS`, `entity_id`, recipient recorded, no secret/token value logged in cleartext, §M+2).

### AC-3: Failed send is recorded, not silently dropped
**Given** the email provider rejects or errors on the send
**When** the failure is observed
**Then** the `NOTIFICATIONS` row is marked `status = failed` (not left dangling) and the failure is surfaced for retry/operator visibility;
**And** the account remains unverified — failure to email never marks an account verified.

### AC-4: Idempotent, de-duplicated sends
**Given** the same `identity.user.signed_up` event is delivered more than once (at-least-once event delivery)
**When** the system has already sent a `kind = email_verification` notification for that `user_id`/token
**Then** it does **not** send a duplicate email; the redundant trigger is a no-op against the existing `NOTIFICATIONS` row (mirrors the read-before-write idempotency discipline the platform uses elsewhere).

### AC-5: Resend produces a fresh verification email
**Given** `us_mother_signup` AC-5 has issued a fresh token (invalidating prior unused ones) and re-enqueued a verification email
**When** the system processes the resend trigger
**Then** it sends a new verification email carrying the new token and records a **new** `NOTIFICATIONS` row (`kind = email_verification`); the prior row is left as historical record.

## Edge Cases & Negative Scenarios

### EDGE-1: Provider timeout / transient outage
The provider is unreachable or times out. The send is treated as AC-3 failure (`status = failed`)
and is eligible for retry; no duplicate `sent` row is created when a retry later succeeds (the row
transitions `queued → sent`, it is not re-inserted).

### EDGE-2: Hard bounce / invalid recipient address
The provider reports the address is undeliverable. `status = failed` is recorded with the bounce
reason where available; this is not retried indefinitely. The unverified account is unaffected.

### EDGE-3: Duplicate event delivery (at-least-once)
The same signup event arrives twice in quick succession. Per AC-4 exactly one email is sent;
concurrent duplicate processing must not both insert a `sent` `NOTIFICATIONS` row for the same token.

### EDGE-4: Token already consumed before the email is opened
The mother verifies via an earlier email, then a delayed/retried send delivers a second copy. The
link is single-use (owned by `us_mother_signup` EDGE-3, idempotent "already verified"); this story
takes no special action beyond recording the send.

## Out of Scope

- **OOS-1: Token creation, TTL, and single-use semantics** — owned by `us_mother_signup` (identity); `EMAIL_VERIFICATION_TOKENS` is identity's table. This story consumes the token, it does not mint or expire it.
- **OOS-2: The verify-link landing page and `email_verified_at` state change** — owned by `us_mother_signup` AC-2.
- **OOS-3: Choosing the email provider** — undecided (§M+4); resolved in `/sdlc-stack` (see Q-1).
- **OOS-4: SMS / in-app / push notifications** — not in v1; email is the only channel (§M+4).

## Flat Screens

This is an event-driven backend story (`side: system`); there is **no interactive UI**. The only
human-visible surface is the rendered email itself, plus an internal send-status indicator.

| Screen | Purpose |
|---|---|
| Verification email (rendered) | The transactional email body carrying the single-use 24h verification link |
| Send-status indicator (internal) | The `NOTIFICATIONS` row status (`queued`/`sent`/`failed`) for support/operator visibility — not a mother-facing screen |

## Decisions log

### D-1: Delivery is owned here; trigger/token owned by identity
**Chosen: This story owns rendering + delivery + send-logging; `us_mother_signup` owns the token and the verify-link consumption.**

Rationale (per locked decision): the epic keeps email delivery in `notifications` (the leaf
service) rather than scattering it into triggering services, so the provider integration,
templating, and send-logging are designed once. This story consumes identity's
`identity.user.signed_up` signal and sends the verification email whose link `us_mother_signup`
consumes; it records a `NOTIFICATIONS` row (`kind = email_verification`, `status`).

### D-2: Idempotent, de-duplicated sends
**Chosen: De-duplicate sends per token/user so at-least-once event delivery never double-emails.**

Rationale (per locked decision): "Idempotent send; retried sends de-duplicated." Aligns with the
platform's read-before-write idempotency discipline.

## Open Questions for Product

- **Q-1: Transactional email provider (§M+4).** Email delivery depends on the v1 email provider,
  which is **undecided** and will be chosen in `/sdlc-stack`. Templating engine, from-address,
  bounce/webhook handling, and retry policy depend on that choice.
- **Q-2: Retry policy and failure escalation.** How many retries on `status = failed`, over what
  window, and how an operator is alerted to a stuck verification send — deferred to tech/stack.
