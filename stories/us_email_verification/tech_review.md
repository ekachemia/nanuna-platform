---
story_id: us_email_verification
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: false
---

# Independent design review — Send account verification email (re-review)

Re-review of the amended design after the prior **block** (F-1: the consumed
`identity.user.signed_up` event and its `resend_seq` had no producer). The design has been
re-anchored on the **Supabase Auth Send-Email webhook** — a real producer.

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 | yes — `POST /v1/notifications/auth-webhook` (signature-verified Supabase Auth webhook) → `INSERT ON CONFLICT` `NOTIFICATIONS` row | yes — Happy path "one NOTIFICATIONS row created" | ok |
| AC-2 | yes — `status=sent` + redacted `AUDIT_LOG`; no token in payload/ledger | yes — Happy path + "no token value" redaction assertion | ok |
| AC-3 | yes — in-scope `failed` scoped to DB/recorder write error; never mutates identity | yes — Failure modes "DB write error ⇒ failed; account unverified" | ok |
| AC-4 | yes — `INSERT ON CONFLICT (dedupe_key) DO NOTHING` | yes — Idempotent "redelivered webhook ⇒ one row, second no-op" | ok |
| AC-5 | yes — `dedupe_key = email_verification:<user_id>:<sent_at>`; a fresh `auth.resend` carries a new `sent_at` ⇒ new historical row | yes — Boundary "resend ⇒ new sent_at ⇒ new row"; "distinct sends not collapsed" | ok |
| EDGE-1 | yes — forward-only `queued→sent`, no re-insert on retry | yes — Failure modes EDGE-1 | ok |
| EDGE-2 | yes — provider bounce explicitly out of scope (deferred webhook story, Q-2) | yes — stated; in-scope failed = DB error only | ok (scope honest) |
| EDGE-3 | yes — concurrent dup, `ON CONFLICT` loser stops | yes — "Concurrency test with real parallel transactions" racing the same `dedupe_key` | ok |
| EDGE-4 | yes — record-only, no identity action | yes — Failure modes EDGE-4 | ok |

## Findings

### F-1 (RESOLVED — was blocking) — producer/consumer event contract now real
The prior blocking defect (handler bound to a non-existent `identity.user.signed_up` event, with a
fabricated `resend_seq` no producer emits) is **closed**. The recorder is now driven by the
**Supabase Auth Send-Email Hook / Database Webhook** (D-5), the authentic producer Supabase already
fires when it sends the verification email — at signup and on each `auth.resend`. The payload
`{ user_id, email, email_action_type, sent_at }` is what Supabase actually carries, and the dedupe
key is re-keyed off the webhook's own `sent_at` (a value the producer emits) rather than a fabricated
sequence. AC-1 is now reachable; AC-5 resends get a fresh `sent_at` ⇒ a new historical row, while
redelivery of the same send repeats `sent_at` ⇒ de-dupes. The webhook is **signature-verified before
any write** (forgery/replay control), keeping the recipient producer-authoritative. This is the
single most important fix and it is sound.

### F-2 (advisory · boundary clarity) — "status=sent" is recorder semantics, not a held Resend ack
Honestly documented (Summary, D-1, RISK-1, invariants): this module never calls Resend and never
holds the token; `status=sent` means "Supabase sent the verification email (the webhook attests it),"
not a `messages.send` ack this module holds. AC-2's "the email provider accepts the message" cannot
be observed here. This is the correct boundary per `us_mother_signup` D-3 — not a defect. The design
already flags it and defers true delivery/bounce reconciliation to the future webhook story (Q-2).
**Suggested fix (optional):** none required; consider a `recorded_only` note on the row so support
does not over-trust `sent`. **Ref:** AC-2 / RISK-1

### F-3 (advisory · multi-tenancy) — recipient producer-authoritative via signed webhook
`user_id`/`email` come from the Supabase-signed webhook (signature verified before any write), so the
recipient is producer-authoritative; no identity read-back is needed here. The design explicitly
calls out the deliberate asymmetry with `us_receipt_email` (which derives the recipient by read-back
because its event does not carry the address). This is now a conscious, documented choice — closes
the prior advisory F-4. **Ref:** §3 tenancy spine

## Sensitivity check
`sensitivity: false` is **confirmed** and matches `tech.md` frontmatter. The module never holds the
verification token (Supabase-managed, not in the webhook payload), never calls Resend, handles no
cards/credentials, and exposes no new mother-facing public endpoint (the webhook is
internal/service-authenticated and signature-verified). The only data touched is the recipient email
(already held by identity) on a service-role-only ledger. No PII/money/credential/token/authorization
vector is introduced. If a future change moves the actual send (with the token) into this module,
re-evaluate to `true` — the design states this explicitly.

## Verdict
pass: the contract is sound and fully covered — advancing to dev. The prior blocking finding (F-1)
is fully resolved: the recorder is re-anchored on the real Supabase Auth webhook producer with a
dedupe key keyed off webhook-carried `sent_at`, signature-verified, and idempotent. 0 blocking, 2
advisory (boundary-semantics clarity + documented tenancy asymmetry — neither blocks). sensitivity
false is correct and confirmed.
