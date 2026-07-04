---
story_id: us_receipt_email
status: needs-test
author: verify-engine
created: 2026-07-04
last_run: 2026-07-04
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Settlement receipt email [layer=be]

Event-driven / system story (`side: system`, `sensitivity: false`, no interactive fe screens —
Design Critic confirmed non-sensitive). On `billing.visit.settled` the `notifications` module renders
an itemized, VAT-inclusive settlement receipt (line items grouped by type + total, GEL formatted from
integer tetri), sends it via the Resend `EmailSender` port (mocked in tests), records one
`public.notifications` row (`kind = settlement_receipt`) + an `AUDIT_LOG` entry, and is
idempotent/de-duplicated by a unique `dedupe_key = 'settlement_receipt:<visit_id>'`.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 settled event ⇒ one receipt row + send | spec.md | receipt-recorder.test.ts:ac1_creates one settlement_receipt row status=sent and calls EmailSender.send once | integration | ✓ passing |
| AC-2 itemized, VAT-inclusive, GEL | spec.md | receipt-recorder.test.ts:ac2_f1_total equals VISITS.total_gel formatted ₾; each type present; amounts formatted | integration | ✓ passing |
| AC-2 itemized/grouped/VAT footnote (pure) | spec.md | receipt-renderer.test.ts:ac2_lists each type section with a bilingual label; ac2_shows the VAT-inclusive total formatted in ₾ and a VAT footnote | unit | ✓ passing |
| AC-3 voided items excluded (DB) | spec.md | receipt-recorder.test.ts:ac3_voided items are absent and do not contribute to the shown total | integration | ✓ passing |
| AC-3 empty group omitted (pure) | spec.md | receipt-renderer.test.ts:ac3_a visit with only service + cafe renders no childcare/retail sections; ac3_a voided item does not appear | unit | ✓ passing |
| AC-4 send success ⇒ status=sent + audit, no card/token | spec.md | receipt-recorder.test.ts:ac4_records a notification.settlement_receipt.sent audit entry with no card/token values | integration | ✓ passing |
| AC-4 send failure ⇒ status=failed + reason; visit stays settled | spec.md | receipt-recorder.test.ts:ac4_a provider reject marks the row failed with a reason and does not reverse settlement | integration | ✓ passing |
| AC-5 duplicate event ⇒ one row/one send | spec.md | receipt-recorder.test.ts:ac5_the same event delivered twice ⇒ exactly one row and exactly one send | integration | ✓ passing |
| EDGE-1 non-settled visit ⇒ no send | spec.md | receipt-recorder.test.ts:edge1_a closed-but-unpaid visit ⇒ no send; row swept to failed | integration | ✓ passing |
| EDGE-2 provider timeout ⇒ failed; retry never re-inserts | spec.md | receipt-recorder.test.ts:ac4_...provider reject; **edge2_a failed receipt row is not re-inserted on a redelivered event** (added) | integration | ✓ passing (gap filled) |
| EDGE-3 concurrent duplicate processing (GOLDEN RACE) | spec.md | receipt-dedupe-race.test.ts:edge3_N parallel settled events for one visit ⇒ exactly one row + one send; losers report duplicate | concurrency (real parallel tx) | ✓ passing |
| EDGE-4 refund after settlement | spec.md | (n/a — genuinely OOS-2; no refund code in this story; receipt is historical/unchanged) | — | ⚠ deferred — out of scope (OOS-2) |
| EDGE-5 hard bounce / invalid recipient | spec.md | receipt-recorder.test.ts:ac4_...provider reject (same failure path ⇒ status=failed + reason) | integration | ✓ passing (shared failure path) |
| F-1 tetri → GEL formatting | tech.md charter | receipt-formatter.test.ts:f1_* (12345→₾123.45, 5000→₾50.00, 0→₾0.00, boundaries); renderer f1_*; recorder ac2_f1_ | unit + integration | ✓ passing |
| F-2 owner-authoritative recipient | tech.md charter | receipt-recorder.test.ts:ac1_ (to == owner email); **f2_a settled event whose motherId points at a DIFFERENT user still sends to the visit owner** (added, adversarial) | integration | ✓ passing (gap filled) |
| D-3 dedupe key shape | tech.md D-3 | receipt-formatter.test.ts:d3_key is settlement_receipt:<visit_id> | unit | ✓ passing |
| RISK-1 read-back sum vs total_gel mismatch | tech.md RISK-1 | (log-only safeguard; renders authoritative total) | — | ⚠ deferred — non-blocking log-only path (OOS-1 safeguard) |

## Gap Analysis

Two gaps identified against the charter's explicit items and filled by ADDING tests (product code
untouched):

- **F-2 adversarial (added `f2_...`):** the existing `ac1_` proved the recipient equals the owner
  email, but did not prove an event whose `motherId` points at a *different* user cannot redirect the
  send. Added a test seeding a distinct "attacker" user and passing that id as `event.motherId`; the
  send + persisted `to_email` still go to the visit owner's address (read from `users` by
  `visit.mother_id`), never the event-supplied user. This locks the owner-authoritative invariant
  (BLOCKING FIX F-2/F-3) — the reason sensitivity stays `false`.
- **EDGE-2 retry-never-re-inserts (added `edge2_...`):** the charter requires "retry transitions the
  existing row … rather than inserting a duplicate." Added a test: first delivery fails
  (`status=failed`), the at-least-once event is redelivered → `ON CONFLICT (dedupe_key) DO NOTHING`
  no-ops (`outcome=duplicate`, same `notificationId`); exactly one row, no second send, visit stays
  settled. This locks the "never re-inserts" invariant (EDGE-2 / NFR-2).

## Code Review

Reviewed the diff (`receipt.service.ts`, `receipt.renderer.ts`, `dto/receipt.dto.ts`,
`email/email-sender.ts`, `email/resend-email-sender.ts`, `notifications.module.ts`) against tech.md +
spec.md.

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance — `formatGel`, `ReceiptModel`, `BillingVisitSettledEvent`, `receiptDedupeKeyFor` all match the Typed Contract Slot exactly (tetri integers, no `to_email` on event) | — | conforms |
| F-1 correctness — every line amount and the total go through `formatGel` (`tetri/100`, 2dp); no verbatim integer render | — | correct |
| F-2 correctness — recipient read from `users.email WHERE id = visit.mother_id` (the DB visit row), never `event.motherId`; scoped read-back by `visit_id` | — | correct (owner-authoritative) |
| AC-3 — `WHERE visit_id = ? AND voided_at IS NULL` filters voided items; empty type groups omitted in renderer | — | correct |
| Golden-race fidelity — dedupe is DB-enforced (`INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` + unique index), not an app-level "have we sent?" check | — | correct |
| Audit — `notification.settlement_receipt.sent` written in the SAME transaction as the status flip; `actor_user_id=null` (system); `after` carries no card/token/PAN | — | correct (redacted) |
| AC-4 — send reject/timeout/bounce caught → `status=failed` + `failure_reason`; visit/payment state never written | — | correct (settlement never reversed) |
| **Event-bus wiring** — `handleVisitSettled` is a plain service method; there is no `@OnEvent('billing.visit.settled')` subscription, and billing's `BillingEventPublisher.publish` is a documented MVP **no-op** (logs only). No live in-process bus connects producer → consumer yet. | advisory | Consistent with the established codebase pattern (booking-notifications is likewise not bus-wired; publisher is a seam for "later stories"). The unit-of-work (handler + dedupe + render + record) is fully tested. Not blocking for this story's ACs (rendering/dedupe/recipient/recording); the live-bus binding is a cross-cutting MVP decision that spans the whole billing publisher. Flagged for the operator. |
| `SettlementReceiptOutcome` includes a `skipped` variant that the current code never returns (non-settled ⇒ `failed`, not `skipped`) | advisory | Dead union arm; harmless. No behavior impact. |

No blocking findings.

## Acceptance-coverage gate

- ACs covered: **5/5** — AC-1, AC-2, AC-3, AC-4, AC-5 each map to at least one passing test. **PASS.**
- EDGEs covered: 4/5 mapped to passing tests (EDGE-1, EDGE-2, EDGE-3, EDGE-5); EDGE-4 is genuinely
  out of scope (OOS-2, refund notifications not this story) — no uncovered in-scope EDGE.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-04 | pass | 0 | Merged origin/main (additive union on notifications.module.ts: aliased the two distinct EMAIL_SENDER symbols; schema/index.ts merged clean). Typecheck clean. Full api suite green. 4 receipt files (21 tests incl. 2 added gap tests) pass; the golden dedupe race passes with real parallel transactions. Two transient EMAXCONNSESSION failures during an overlapping full-suite run were confirmed environmental (passed in isolation once the pooler drained). |

## Coverage Summary

- ACs covered: 5/5 (all passing) — coverage gate PASS
- EDGEs covered: 4/5 passing + EDGE-4 out of scope (OOS-2)
- RISKs tested: 0/1 (RISK-1 is a non-blocking log-only safeguard)
- Golden tests / concurrency: dedupe golden race passing (real parallel transactions)
- Code review: 0 blocking, 2 advisory
