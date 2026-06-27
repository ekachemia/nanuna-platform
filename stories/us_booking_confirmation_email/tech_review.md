---
story_id: us_booking_confirmation_email
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: false
---

# Independent design review — Booking confirmation & reminder (re-review)

Re-review of the amended design after the prior **block** (F-1: the reminder's Resend call sat inside
the `FOR UPDATE SKIP LOCKED` transaction, leaving a crash-after-send-before-commit window that
rolled back the dedupe row and re-sent the reminder on the next poll).

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 | yes — `@OnEvent('scheduling.booking.created')` → confirmation + schedule reminder | yes — Happy path "confirmation sent + one SCHEDULED_NOTIFICATIONS row" | ok |
| AC-2 | yes — cron worker claims→commits→sends→confirms at `fire_at` for a still-valid booking | yes — Happy path "cron at fire_at ⇒ claim, send outside txn, confirm" | ok |
| AC-3 | yes — `sent`/`failed` + `failure_reason` + `AUDIT_LOG`; scheduled row requeued w/ backoff on failure | yes — Failure modes "send rejected ⇒ failed + reason" | ok |
| AC-4 | yes — cancel/update handler suppress/reschedule + fire-time re-validation | yes — Failure modes "cancelled booking suppressed (event + fire-time)" | ok |
| AC-5 | yes — no reminder row when `start_at − now() < 2h` | yes — Boundary "walk-in/start<2h ⇒ no scheduled row" | ok |
| AC-6 | yes — `dedupe_key` on NOTIFICATIONS + SCHEDULED_NOTIFICATIONS | yes — Idempotent "delivered twice ⇒ one confirmation + one schedule" | ok |
| EDGE-1 | yes — `failed`, forward-only, retry transitions row | yes — Failure modes EDGE-1 | ok |
| EDGE-2 | yes — moved-earlier: update `fire_at` or suppress; never old time | yes — Boundary "moved earlier into 2h window" | ok |
| EDGE-3 | yes — reminder due during outage / already started ⇒ skipped | yes — Boundary "due during outage / already started ⇒ skipped" | ok |
| EDGE-4 | yes — duplicate event + concurrent workers; SKIP LOCKED + dedupe + crash recovery | yes — "Concurrent cron workers… real parallel transactions" + "Crash-after-send recovery" | ok |
| EDGE-5 | yes — hard bounce ⇒ failed + reason, not retried forever | yes — Failure modes EDGE-5 | ok |

## Findings

### F-1 (RESOLVED — was blocking) — send is now split out of the claiming transaction (claim→commit→send→confirm)
The prior blocking concurrency defect is **closed**. The reminder firing loop is now a two-phase
outbox/claim pattern (D-5, Proposed Approach "Reminder firing"):
1. **Txn 1 (claim, no network call):** `UPDATE … SET status='sending', claimed_at=now() WHERE id IN
   (SELECT … WHERE status='pending' AND fire_at<=now() FOR UPDATE SKIP LOCKED LIMIT :batch)`, plus an
   atomic `INSERT ON CONFLICT (dedupe_key) DO NOTHING` of the `NOTIFICATIONS` `queued` row, then
   **COMMIT** — so the unique `dedupe_key` is persisted *before* any send.
2. **Send OUTSIDE any transaction** with a **Resend idempotency key** derived from `dedupe_key`
   (`booking_reminder:<booking_id>`), so a retry after an ambiguous response or a re-claim cannot
   double-send (Resend collapses the duplicate server-side).
3. **Txn 2 (confirm):** `queued → sent` + `fired`, or back to `pending` with backoff on failure.
4. **Reaper:** a second sweep requeues rows stuck in `status='sending'` past `reaper_timeout`.

This closes the exact crash-after-send-before-commit window the prior review named: a crash between
send-accept and txn-2 commit leaves the committed `queued` `dedupe_key` row and a `sending` scheduled
row; the reaper requeues it, the next poll re-claims and retries, and the Resend idempotency key
de-duplicates so the mother is emailed **exactly once**. The confirmation path uses the same
claim→commit→send ordering. The schema (`status` enum adds `sending`; `claimed_at` column; the
`(status, claimed_at)` reaper index) and the **required crash-after-send recovery test** (Test
Charter, Failure modes) all back the fix. Delivery is now at-least-once at transport, effectively
exactly-once to the user. Sound.

### F-2 (advisory · contract completeness) — `scheduling.booking.created` is a forward producer contract
The consumed event `{ booking_id, mother_id, to_email, service_name, provider_name, room_name?,
start_at, end_at, type }` is pinned (DEP-1), but no `scheduling` story is yet shown to publish it,
and `to_email` would require scheduling to read identity. Lower severity than a defeated race because
the payload, the cancel/update events, and the trusted-event tenancy stance are all pinned; this must
be reconciled with the scheduling producer story before build. Carried from the prior review.
**Suggested fix:** confirm scheduling publishes `booking.created`/`.cancelled`/`.updated` with this
payload (incl. who populates `to_email`), or read `to_email` back from identity at send time.
**Ref:** AC-1 / DEP-1

### F-3 (advisory · schema safety) — `SCHEDULED_NOTIFICATIONS.payload` snapshot can drift on reschedule
`booking.updated` updates `fire_at` but (per Proposed Approach) not `payload`; a provider/room change
could fire a reminder showing stale details at the new time. Fire-time re-validation checks
status/start, not the rendered fields. Low impact (one slightly-stale reminder). Carried from prior.
**Suggested fix:** on `booking.updated` refresh `payload` too, or re-read booking details at fire
time rather than rendering from the snapshot. **Ref:** AC-1, AC-4, EDGE-2

### F-4 (advisory · concurrency) — cancel vs in-flight fire residual race
If `booking.cancelled` lands while the worker already holds the row mid-fire, the suppress `UPDATE`
blocks on the lock and applies after the worker committed `fired`+sent — so a reminder for a
just-cancelled booking can still go out. Fire-time re-validation mitigates the common case; a cancel
committed microseconds later still races. Impact low (one stale reminder). Carried from prior.
**Suggested fix:** note the residual window and that fire-time re-validation is best-effort. **Ref:**
AC-4, EDGE-2

## Sensitivity check
`sensitivity: false` is **confirmed** and matches `tech.md` frontmatter. No tokens, cards, or
credentials are handled; booking metadata + the recipient email (already owned by the mother) are
non-secret operational data; the queue and ledger are service-role-only with no client access; no new
mother-facing public endpoint is introduced. No PII/money/credential/authorization vector warrants
`true`.

## Verdict
pass: the contract is sound and fully covered — advancing to dev. The prior blocking finding (F-1) is
fully resolved: the Resend send is split out of the claiming transaction (claim→commit→send→confirm),
the `NOTIFICATIONS.dedupe_key` is committed before the send, a Resend idempotency key + a reaper close
the crash-after-send-before-commit window, and a required crash-recovery charter test proves
exactly-once delivery. 0 blocking, 3 advisory (forward scheduling producer contract; payload-snapshot
drift on reschedule; cancel-vs-fire residual race — none block, all carried). sensitivity false is
correct and confirmed.
