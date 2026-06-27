---
story_id: us_email_verification
status: draft
author: tech-architect
created: 2026-06-26
services:
  - notifications
sensitivity: false
verdict: ready
complexity: small
services_modified: [notifications]
services_read: [identity]
service_description_review_needed: yes
---

# Tech Design — Send account verification email

## Summary

This story is, by design, a **thin recorder** — not the actual sender of the auth verification
email. Per `us_mother_signup` **D-3**, the verification email is physically sent by **Supabase
Auth via Resend SMTP** (Supabase owns the token, the link, and the send). So the honest boundary
is: **Supabase sends; `notifications` records.**

The recorder is driven by the **Supabase Auth webhook** — the real producer (BLOCKING FIX, was
`identity.user.signed_up`, which `us_mother_signup` never publishes). Supabase fires an **Auth
Hook / Database Webhook** when it sends a verification email (on `auth.users` insert at signup, and
on each `auth.resend`). That webhook POSTs to a notifications endpoint
(`POST /v1/notifications/auth-webhook`) carrying what Supabase actually knows — `user_id`, `email`,
the email-action type, and a **`sent_at` send timestamp** from the webhook event. The endpoint
writes a **`NOTIFICATIONS`** row (`kind = email_verification`, `status`) so support and audit
(§M+2) have one ledger of "did the verification email go out?", even though the bytes left through
Supabase, not through our Resend client. The row is created **idempotently** so at-least-once
webhook delivery never writes a duplicate, and each genuine resend gets its own historical row —
the dedupe key is re-keyed off a value the **webhook actually carries** (`user_id` + the webhook's
send `sent_at`/sequence), not a fabricated `resend_seq` (BLOCKING FIX). The key tradeoff
(D-1/RISK-1) is that `status` here reflects *Supabase sent the email* (per the webhook), not a
Resend `messages.send` acknowledgement we hold ourselves; this module **never calls Resend** and
**never holds the token** — both stay Supabase-managed (D-1). True delivery/bounce state lives in
the Supabase/Resend webhook stream, which v1 reconciles best-effort.

## Proposed Approach

- **Producer = the Supabase Auth webhook (BLOCKING FIX).** The original design consumed an
  in-process `identity.user.signed_up` event that `us_mother_signup` never publishes (its signup
  path only writes `AUDIT_LOG user.signup` and lets Supabase send the email). Re-based on a **real
  producer**: Supabase Auth fires a **Send-Email Auth Hook / Database Webhook** when it sends the
  verification email — at signup (`auth.users` insert) and on each `auth.resend`. The hook is
  configured against this module in the Supabase project (not a migration; see DEP-3).
- **NestJS `notifications` module** exposes an **internal, service-authenticated** endpoint
  `POST /v1/notifications/auth-webhook` (Supabase-signed; no mother-facing surface, leaf service)
  that receives the webhook payload `{ user_id, email, email_action_type, sent_at }`. The webhook
  signature/secret is verified before any write (replay/forgery control).
- **On each webhook call** (for `email_action_type ∈ {signup, recovery→n/a v1}`; v1 records the
  signup/verification sends), the handler:
  1. Computes the idempotency key from values **the webhook actually carries**:
     `dedupe_key = 'email_verification:' + user_id + ':' + sent_at` (the webhook's per-send
     timestamp; an opaque send-sequence id from the webhook may substitute if present). It attempts
     `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` into `NOTIFICATIONS` with
     `{ kind: 'email_verification', mother_id: user_id, to_email: email, status: 'queued' }`.
  2. If the insert is a **no-op** (row already exists) ⇒ stop: this is a **redelivered** webhook for
     the same send (AC-4 / EDGE-3); do **not** record again.
  3. If the insert **created** the row ⇒ mark `status = 'sent'`, `sent_at = <webhook sent_at>` and
     write an `AUDIT_LOG` `notification.email_verification.sent` entry (actor = system; `entity =
     NOTIFICATIONS`, `entity_id`; recipient recorded; **no token value logged** — §M+2). Because
     the actual send is Supabase's, "sent" means *Supabase sent the verification email* (the webhook
     attests it), not a Resend ack this module holds. (See D-1 for why this is a recorder, not a
     sender.)
- **Resend trigger (AC-5):** a resend re-issues a **fresh token** in `us_mother_signup` AC-5 (via
  `auth.resend`); Supabase fires the **same webhook again with a new `sent_at`**. Because the
  dedupe key incorporates the webhook's `sent_at`, each genuine resend produces a **new** historical
  `NOTIFICATIONS` row (AC-5), while a *redelivered* webhook for that same send still de-dupes on the
  identical `sent_at`. No fabricated `resend_seq` is needed (the producer never emitted one). (See
  D-2.)
- **Failure recording (AC-3) — in-scope failures only:** this module never calls Resend and never
  observes provider bounces, so the only in-scope `failed` is a **DB/write error** on the recorder
  path (a row stuck `queued` after a failed post-insert update is swept to `failed` and surfaced via
  the internal Send-status indicator). **Provider-side bounce/delivery failure is out of scope for
  this recorder** — it lives in the future Supabase/Resend delivery-webhook story (Q-2), not here.
  The account's unverified state is owned by identity and is **never** mutated here.
- **Drizzle** models `NOTIFICATIONS` (this module owns the table); the unique index on `dedupe_key`
  is emitted as SQL into `supabase/migrations/`.
- **Boundary note (D-1):** because Supabase sends the auth verification email, this module does
  **not** call the Resend SDK for `email_verification` and **never holds the verification token**.
  The Resend client is introduced by `us_booking_confirmation_email` (the first notifications-owned
  send). This story's only product surface is the webhook recorder + the `NOTIFICATIONS` ledger +
  audit entry.
- **Trusted producer (tenancy):** `user_id`/`email` come from the **Supabase-signed** auth webhook
  (verified signature), so the recipient is producer-authoritative; no separate identity read-back
  is required here. (Asymmetry with `us_receipt_email`, which derives the recipient by read-back, is
  deliberate — there the producing event does not carry the address.)

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// Consumed via the Supabase Auth Send-Email webhook (the REAL producer).
// POST /v1/notifications/auth-webhook  — Supabase-signed; signature verified before any write.
export const AuthEmailWebhookPayload = z.object({
  user_id: z.string().uuid(),
  email: z.string().email().transform((e) => e.trim().toLowerCase()),
  email_action_type: z.enum(['signup', 'recovery', 'email_change', 'invite']),
  sent_at: z.string().datetime(), // the webhook's per-send timestamp; part of the dedupe key
});
export type AuthEmailWebhookPayload = z.infer<typeof AuthEmailWebhookPayload>;
// dedupe_key = `email_verification:${user_id}:${sent_at}` — keyed off values the webhook carries,
// NOT a fabricated resend_seq. A redelivered webhook for the same send repeats sent_at ⇒ de-dupes;
// a genuine resend carries a new sent_at ⇒ a new historical row (AC-5).

// NOTIFICATIONS kinds (notifications service owns this enum)
export type NotificationKind =
  | 'email_verification'
  | 'booking_confirmation'
  | 'booking_reminder'
  | 'settlement_receipt';

export type NotificationStatus = 'queued' | 'sent' | 'failed';

// Canonical send record (read model)
export interface NotificationRecord {
  id: string;                 // uuid
  motherId: string;           // = USERS.id (recipient mother)
  kind: NotificationKind;
  toEmail: string;            // normalized recipient
  status: NotificationStatus;
  dedupeKey: string;          // unique; 'email_verification:<user_id>:<sent_at>'
  sentAt: string | null;
  failureReason: string | null;
  createdAt: string;
}

// GET /v1/notifications/:id (internal only — support/operator visibility)
export interface GetNotificationResponse extends NotificationRecord {}
```

### Invariants

- Exactly one `NOTIFICATIONS` row per Supabase **send** (per `(user_id, sent_at)`) — enforced by a
  **unique index on `dedupe_key`**; a **redelivered** auth webhook for the same send is a no-op
  (AC-4 / EDGE-3).
- A genuine **resend** (a new Supabase send ⇒ a new webhook `sent_at`) creates a **new** row; the
  prior row is preserved as history (AC-5).
- `status` transitions are forward-only `queued → sent` or `queued → failed`; a row is never
  re-inserted on retry — a later success transitions the existing row (EDGE-1).
- The verification **token/link is never stored in `NOTIFICATIONS` or `AUDIT_LOG`** in cleartext
  (§M+2) — it is Supabase-managed and never reaches this module (it is not in the webhook payload).
- This module **never** mutates identity state: a failed/duplicate record never marks an account
  verified or unverified (AC-3, OOS-2).
- `to_email`/`user_id` are taken from the **Supabase-signed webhook** (producer-authoritative,
  signature verified) — the recipient is trusted from the producer; `to_email` is recorded
  normalized (trim + lowercase), matching the identity normalization spine.
- Provider-side bounce/delivery `failed` is **out of scope** for this recorder (deferred to the
  future delivery-webhook story, Q-2); the only in-scope `failed` is a DB/recorder write error.

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.notifications` | add | The §M `NOTIFICATIONS` sent-email ledger; owned by the notifications service; first created here. |
| `public.audit_log` | (existing) | Created by `us_mother_signup`; this story only appends `notification.*` entries. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| notifications | id | uuid | no | gen_random_uuid() | PK |
| notifications | mother_id | uuid | no | — | FK → `public.users.id`; recipient mother |
| notifications | kind | notification_kind (enum) | no | — | enum: email_verification, booking_confirmation, booking_reminder, settlement_receipt |
| notifications | to_email | citext | no | — | normalized recipient address |
| notifications | status | notification_status (enum) | no | `'queued'` | enum: queued, sent, failed |
| notifications | dedupe_key | text | no | — | unique idempotency key per (kind, subject[, seq]) |
| notifications | sent_at | timestamptz | yes | — | set when status → sent |
| notifications | failure_reason | text | yes | — | bounce/error reason where available (EDGE-2) |
| notifications | created_at | timestamptz | no | now() | |
| notifications | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| notifications | dedupe_key | unique | the idempotency guarantee — at-most-one send per subject (AC-4, EDGE-3) |
| notifications | (mother_id, kind) | btree | support lookup "did mother X get her verification email?" |
| notifications | (status, created_at) | btree | operator sweep of `failed` rows for retry visibility (AC-3) |

### Migration steps

1. `CREATE TYPE notification_kind AS ENUM ('email_verification','booking_confirmation','booking_reminder','settlement_receipt');` — reversible: `DROP TYPE`.
2. `CREATE TYPE notification_status AS ENUM ('queued','sent','failed');` — reversible: `DROP TYPE`.
3. `CREATE TABLE public.notifications (...)` with FK to `public.users` + unique `dedupe_key` — reversible: `DROP TABLE`.
4. Enable RLS on `public.notifications`: **no client access** (service-role only — it is an internal operational ledger). — reversible: disable RLS / drop policies.

> Depends on `us_mother_signup`'s `citext` extension + `public.users` + `public.audit_log`
> migrations (DEP-2).

## Test Charter

### Happy path
- Auth webhook (`email_action_type=signup`) received for a new user ⇒ one `NOTIFICATIONS` row
  created (`kind=email_verification`, `mother_id=user_id`, `to_email`, `status=sent`,
  `sent_at = <webhook sent_at>`), `AUDIT_LOG notification.email_verification.sent` written. (AC-1, AC-2)
- Audit entry records recipient + entity id but **contains no token value** (redaction assertion);
  the webhook payload itself carries no token. (AC-2, §M+2)
- **Webhook signature verification:** a payload with a missing/invalid Supabase signature is
  rejected (401/403) and writes **nothing** (forgery/replay control). (security control)

### Boundary / edge cases
- Resend trigger ⇒ Supabase fires the webhook again with a **new `sent_at`** ⇒ a **new**
  `NOTIFICATIONS` row is created; the prior row is untouched. (AC-5)
- `to_email` normalization: a mixed-case/whitespace email from the webhook is stored normalized. (invariant)
- A DB/recorder write error leaves no dangling row (swept `queued → failed`); account stays
  unverified (no identity mutation). (AC-3, EDGE-1)

### Failure modes
- DB/recorder write error (e.g. post-insert update fails) ⇒ row resolved to `status=failed`,
  surfaced for operator visibility; account unverified. **This is the only in-scope `failed` path**
  — provider bounces are out of scope (deferred to the delivery-webhook story, Q-2). (AC-3, EDGE-1)
- Token already consumed before a delayed duplicate webhook ⇒ this story takes no special action
  beyond the (de-duped) record; no identity state change. (EDGE-4)

### Idempotent de-dupe (required)
- **Redelivered webhook:** the same auth webhook (same `user_id` + `sent_at`) delivered twice ⇒
  exactly one `NOTIFICATIONS` row; the second is a no-op (`ON CONFLICT (dedupe_key) DO NOTHING`). (AC-4)
- **Concurrent duplicate processing:** two requests process the same webhook (same `dedupe_key`) in
  parallel ⇒ exactly one row inserted, exactly one `sent` audit entry; the loser observes the
  conflict and stops. **Concurrency test with real parallel transactions** racing the same
  `dedupe_key`. (EDGE-3)
- **Distinct sends not collapsed:** two webhooks for the same `user_id` with different `sent_at`
  (signup then resend) ⇒ **two** rows (proves the dedupe key is not `user_id`-only). (AC-5)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase Auth webhook (HTTP) | real / contract | POST `/v1/notifications/auth-webhook` with a signed payload; assert recorder effects + signature rejection |
| Supabase Auth + Resend SMTP (the actual send) | **out of scope / not exercised** | the send is Supabase's (D-3); this story records, it does not call Resend (D-1) |
| Postgres unique index | real (local `supabase db reset`) | `ON CONFLICT (dedupe_key)` proves de-dupe under parallel inserts |

## Threat Model

**Sensitivity flag:** false

Rationale: this story neither handles credentials/cards nor exposes the verification token — the
token is Supabase-managed and never enters `NOTIFICATIONS`/`AUDIT_LOG` (D-1). The only data touched
is the recipient email (already held by identity) and an internal operational ledger with no client
access. No new PII exposure or token handling is introduced beyond email. (If a future change moves
the actual *send* into this module with the token in hand, re-evaluate to `true`.)

### Assets at risk
- Recipient email (PII, already in identity); the internal `NOTIFICATIONS` ledger; audit integrity.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Token leakage into the send ledger / audit | low | med | Token is never written to `NOTIFICATIONS`/`AUDIT_LOG` and is not in the webhook payload — only Supabase holds it (invariant) |
| Forged/replayed webhook causing spurious records or spoofed recipient | low | med | Webhook **signature verified** before any write; redelivery de-duped on `dedupe_key`; send is Supabase's (no Resend call here) so no email is emitted by this module |
| Cross-tenant read of the send ledger | low | low | `notifications` is service-role only (RLS: no client access) |

### Controls required
- Service-role-only access to `public.notifications` (no RLS client policy).
- **Auth-webhook signature/secret verified** before any write (forgery/replay control).
- Audit entries redacted — recipient + entity recorded, never the token.
- Webhook handler de-dupes on `dedupe_key` (`user_id:sent_at`) before any record/audit write.

## Risks

### RISK-1 (low): "sent" semantics are weaker than a held send ack
Because Supabase sends the auth verification email (D-3), this story's `status=sent` means *signup
succeeded and Supabase initiated the verification email*, not *Resend acknowledged `messages.send`*.
Blast radius: support reading the ledger may over-trust "sent" if Supabase later bounces. Mitigation:
documented here; true delivery/bounce reconciliation belongs to a future Supabase/Resend
webhook-ingestion story (Q-2 carried). Non-blocking.

### RISK-2 (low): Domain-doc / boundary clarity
§M lists `NOTIFICATIONS` as the sent-email log; here it is partly a *recorder* of a Supabase-owned
send for the `email_verification` kind specifically (the other kinds are genuine notifications-owned
sends). Blast radius: a reader expecting symmetric "notifications sends everything". Mitigation:
stated in Summary + D-1; appended to `notifications.md`. Non-blocking.

## Non-Functional Requirements
- **NFR-1**: Webhook handling is off the signup critical path — Supabase fires the webhook out of
  band after it has sent the email, so recording never adds latency to or blocks
  `POST /v1/identity/signup`.
- **NFR-2**: De-dupe is correct under at-least-once delivery and concurrent processing (DB-enforced,
  not app-only).

## Dependencies
- **DEP-1**: The **Supabase Auth Send-Email Hook / Database Webhook** is configured (Supabase
  project setting) to POST `{ user_id, email, email_action_type, sent_at }` to this module's
  `POST /v1/notifications/auth-webhook` on each verification-email send (signup + resend), **signed**
  with a shared secret this module verifies. This replaces the non-existent `identity.user.signed_up`
  event — `us_mother_signup` does not publish a domain event; Supabase's webhook is the real producer.
- **DEP-2**: `us_mother_signup`'s migrations (`citext`, `public.users`, `public.audit_log`) run
  first.
- **DEP-3**: Supabase Auth + Resend SMTP is configured (the actual verification send) — owned by
  `us_mother_signup` D-3 / DEP-1; not configured by this story.

## Decisions Log

### D-1: This story is a recorder, not the sender (Supabase sends the auth email)
**Chosen: record a `NOTIFICATIONS` row + audit entry from the Supabase Auth webhook; do not call Resend for `email_verification`; never hold the token.**
Rationale (per locked architecture + `us_mother_signup` D-3): the auth verification email is
physically sent by Supabase Auth via Resend SMTP, with Supabase owning the token and link. Sending
it again from `notifications` would double-send and require us to hold the token. So `notifications`
provides the §M `NOTIFICATIONS` ledger + §M+2 audit trail for the send, honestly scoped — driven by
the **Supabase Auth Send-Email webhook**, the only real producer (see D-5).
Considered and rejected: disable Supabase auth emails → notifications renders + sends via Resend
(more wiring, and notifications would handle the verification token — *raises* sensitivity; rejected
for v1 per D-3).

### D-2: Idempotency / resend keying (BLOCKING FIX)
**Chosen: unique `dedupe_key = 'email_verification:<user_id>:<sent_at>'`, keyed off the webhook's own per-send timestamp.**
Rationale: de-dupe so at-least-once **webhook redelivery** never double-records, while a genuine
resend — which Supabase fires as a fresh webhook with a new `sent_at` — still gets a new historical
row (AC-5). The original keying used a fabricated `resend_seq` that **no producer emits**; keying off
`sent_at` (a value the webhook actually carries) removes that dependency. DB-enforced via unique
index + `ON CONFLICT`.
Considered and rejected: `email_verification:<user_id>` only (collapses resends into one row — AC-5
fails); a fabricated `resend_seq` (no producer supplies it); app-level "have we sent?" check (races
under concurrency, EDGE-3).

### D-5: Producer = Supabase Auth webhook (BLOCKING FIX)
**Chosen: drive the recorder from the Supabase Auth Send-Email Hook / Database Webhook (signed), not from a non-existent `identity.user.signed_up` event.**
Rationale: the design critic found that `us_mother_signup` publishes **no** `identity.user.signed_up`
event (and no `resend_seq`), so the original handler would never fire (AC-1 unreachable) and resends
would silently collide. Supabase already fires a webhook when it sends the verification email — that
is the authentic producer, carrying `user_id`, `email`, `email_action_type`, and a per-send
`sent_at`. The webhook is signature-verified before any write (forgery/replay control), keeping the
recipient producer-authoritative.
Considered and rejected: amending the already-locked `us_mother_signup` to publish a new domain
event (out of this story's scope, touches another locked contract); polling Supabase (no producer
signal, racy).

### D-3: Sensitivity = false
**Chosen: non-sensitive.**
Rationale (per locked architecture): no token handling, no card data, no new PII exposure beyond an
email the system already holds; the token stays Supabase-managed (D-1). Re-evaluate if the actual
send (with token) ever moves into this module.

## Challenges back to BA
(none — verdict: ready. Carried, non-blocking: Q-2 retry/escalation policy and true bounce
reconciliation belong to a future Supabase/Resend webhook story.)
