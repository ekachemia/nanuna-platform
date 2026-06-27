---
story_id: us_email_verification
services: [notifications]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§4 Onboarding & profiles", "§M Entities & schema (NOTIFICATIONS)", "§M+2 Audit requirements", "§M+4 External integrations (email-only / Resend)"]
---

# Context Pack — us_email_verification

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: notifications

### Relevant Entities
- **`public.notifications`** (this story creates it) — the §M `NOTIFICATIONS` sent-email ledger.
  - `id uuid PK`
  - `mother_id uuid` FK → `public.users.id` (recipient mother)
  - `kind notification_kind` enum: `email_verification | booking_confirmation | booking_reminder | settlement_receipt`
  - `to_email citext` — normalized recipient
  - `status notification_status` enum: `queued | sent | failed` (forward-only)
  - `dedupe_key text UNIQUE` — idempotency key; `email_verification:<user_id>:<sent_at>` (keyed off
    the Supabase Auth webhook's per-send timestamp, NOT a fabricated `resend_seq`)
  - `sent_at`, `failure_reason`, `created_at`, `updated_at`
- **`public.audit_log`** (created by `us_mother_signup`; read/append here) — `actor_user_id`, `action`, `entity`, `entity_id`, `before`, `after` (redacted), `created_at`.
- **`auth.users` / `public.users`** (identity, read-only to us) — source of the recipient `email`.

### Relevant Workflows (§4 — Onboarding & profiles)
- Producer is the **Supabase Auth Send-Email webhook** (signed) → `POST /v1/notifications/auth-webhook`
  with `{ user_id, email, email_action_type, sent_at }`. Verify the signature, then **record** a
  `NOTIFICATIONS` row (`kind=email_verification`), mark `sent` (`sent_at` from the webhook), write
  `AUDIT_LOG`. (NOT a `identity.user.signed_up` event — that producer does not exist; BLOCKING FIX.)
- **The verification email itself is sent by Supabase Auth via Resend SMTP** (`us_mother_signup`
  D-3) — this story does NOT call Resend and never holds the token; it is a recorder, not a sender.
- Resend (AC-5): Supabase fires the webhook again with a new `sent_at` ⇒ a new ledger row; the prior
  row is history. A redelivered webhook (same `sent_at`) de-dupes.

### Invariants That Apply
- Exactly one `NOTIFICATIONS` row per Supabase **send** (`user_id:sent_at`) — unique index on
  `dedupe_key`; a **redelivered** webhook is a no-op via `ON CONFLICT (dedupe_key) DO NOTHING`
  (AC-4, EDGE-3).
- A genuine resend (new webhook `sent_at`) creates a new row (AC-5); two webhooks with different
  `sent_at` must not collapse to one row.
- `status` is forward-only `queued → sent | failed`; never re-insert on retry — transition the
  existing row (EDGE-1). The only in-scope `failed` is a DB/recorder write error; provider bounces
  are out of scope (deferred to the delivery-webhook story, Q-2).
- The **verification token/link is never written** to `NOTIFICATIONS`/`AUDIT_LOG` and is not in the
  webhook payload — it is Supabase-managed (§M+2, D-1).
- The auth webhook is **signature-verified** before any write (forgery/replay control); recipient is
  producer-authoritative.
- This module never mutates identity/account-verified state (AC-3, OOS-2).
- `to_email` stored normalized (trim + lowercase).
- `notifications` is **service-role only** (RLS: no client access) — internal operational ledger.

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| Supabase Auth → notifications | Supabase Auth Send-Email Hook / Database Webhook (signed) | HTTP `POST /v1/notifications/auth-webhook` | carries `{ user_id, email, email_action_type, sent_at }`; the REAL producer (DEP-1). No `identity.user.signed_up` event exists. |
| Supabase Auth → Resend (SMTP) | email provider | **out of this story's scope** | the actual verification email is sent by Supabase (D-3); notifications only records it (D-1) |
| notifications → audit | shared `audit_log` | append `notification.email_verification.sent` | recipient + entity recorded; token never logged (§M+2) |
