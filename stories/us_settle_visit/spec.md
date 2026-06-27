---
story_id: us_settle_visit
title: Settle a visit (exactly-once)
status: needs-design
phase: "§10 — Settlement"
side: system
service: payments
entities_touched: [PAYMENTS, WALLETS, VISITS, AUDIT_LOG]
state_machines_touched:
  - "VISITS.status (open → settled | open → payment_pending)"
  - "PAYMENTS.status (pending → succeeded | pending → failed)"
complexity: medium
blocked_on: stack
created_at: 2026-06-26
epic: epic_wallet_payments
derived_from: [C9, C10]
---

# Settle a visit (exactly-once)

## User Story
As the **system** (on behalf of `reception_admin` closing a visit), I want to charge the mother's
wallet for her visit total exactly once — even under retries, duplicate close requests, and
processor webhook re-delivery — so that a mother is never double-charged and reception always knows
whether a visit is paid, while a child is never held hostage to a billing problem.

## Context & Business Value
Settlement is the system's most important state change (service_mapping Flow 1). When
`reception_admin` closes a visit, billing finalizes `VISITS.total_gel` from the non-voided line
items and hands the amount to payments to collect (§10, §M+1). The defining invariant is
**exactly-once** (§M+3.4): the `WALLETS` card-on-file is charged exactly once per visit even under
retries, with the idempotency key derived from the visit and processor webhook callbacks validated
and de-duplicated. On repeated failure the visit is marked `payment_pending` (retry-then-flag, §10)
and surfaced to reception — but **payment failure never blocks child release** (safety is never
gated on billing, §10). The processor is undecided (§M+4), so ACs are written abstractly over a
generic tokenizing processor.

## Acceptance Criteria

### AC-1: Successful settlement charges the wallet exactly once
**Given** a mother's `VISITS` row with `status = open`, a finalized `total_gel` (in **GEL**, §M+1), all custody records released (close already gated by billing), and a valid `WALLETS` card-on-file
**When** settlement runs at visit close
**Then** the wallet is charged `VISITS.total_gel` against the processor using an **idempotency key derived from the visit id** (§M+3.4);
**And** a `PAYMENTS` row is created/updated with `status = succeeded`, `amount_gel = total_gel`, the unique `idempotency_key`, and the `processor_ref`;
**And** `VISITS.status` transitions `open → settled`;
**And** an `AUDIT_LOG` `payment.attempt` (and on success `payment.succeeded`) event is written for the attempt (card data redacted, §M+2);
**And** a `visit.settled` event is emitted for the receipt email (notifications, §10 / §M+4).

### AC-2: Duplicate settlement requests do not double-charge (exactly-once)
**Given** a visit whose settlement has already succeeded (a `succeeded` `PAYMENTS` row exists for that visit's idempotency key)
**When** settlement is invoked again for the same visit (retry, double-click, re-queued job)
**Then** no second charge is sent to the processor and no second `PAYMENTS` succeeded row is created — the existing result is returned (idempotent no-op);
**And** `VISITS.status` remains `settled`;
**And** `PAYMENTS.amount_gel` charged across the visit's lifetime totals exactly `total_gel` (§M+3.4).

### AC-3: Retry-then-flag on repeated failure (never blocks child release)
**Given** a visit being settled whose charge is declined or errors
**When** the charge fails
**Then** the system auto-retries the charge a small bounded number of times (under the same visit idempotency key, so a late-succeeding retry still charges only once);
**And** if it still fails after the retry budget, `VISITS.status` transitions `open → payment_pending` and the visit is surfaced to reception to resolve (alternate card / manual handling) (§10);
**And** `PAYMENTS` records the attempt(s) with `status = failed` and an incremented `attempt_count`;
**And** **child release / check-out is never blocked by this** — safety is never gated on billing (§10);
**And** an `AUDIT_LOG` `payment.failed` event is written for each failed attempt (§M+2).

### AC-4: Processor webhook callbacks are validated and de-duplicated
**Given** a chosen processor that confirms charge outcomes via asynchronous webhook
**When** a webhook callback for a visit's charge is received
**Then** the callback's authenticity is validated (signature/secret per the processor) before any state change;
**And** repeated deliveries of the same callback are de-duplicated (keyed on the visit idempotency key / processor event id) so a re-delivered webhook never flips state twice or double-counts (§M+3.4);
**And** the resulting `PAYMENTS` / `VISITS` state is consistent with AC-1 / AC-3 exactly once.

### AC-5: Settlement requires a wallet on file
**Given** a visit at close whose mother has no `WALLETS` card-on-file
**When** settlement runs
**Then** no charge is attempted, `VISITS.status` transitions `open → payment_pending`, and the visit is surfaced to reception (collect a card / manual handling);
**And** child release is still never blocked (§10);
**And** an `AUDIT_LOG` `payment.failed` (reason: no wallet) event is written (§M+2).

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent close requests for the same visit (§M+3.4 golden race)
Two close/settlement requests for the same visit run simultaneously. The unique `idempotency_key`
on `PAYMENTS` (derived from the visit) plus the `VISITS.status` transition guard must ensure exactly
one charge is sent and exactly one `succeeded` row exists — the loser observes the already-settled
result. This is the **exactly-once settlement golden race, §M+3.4**, and is non-skippable.

### EDGE-2: Late-arriving success after retry budget exhausted
A charge times out, the system marks the visit `payment_pending`, then a late processor
webhook reports the original attempt actually succeeded. The same visit idempotency key must
reconcile this to a single `succeeded` payment and move the visit `payment_pending → settled`
without a second charge (§M+3.4).

### EDGE-3: total_gel is zero
A visit whose non-voided line items sum to `0 GEL` settles without sending a charge to the
processor: `PAYMENTS` records a zero-amount succeeded settlement and `VISITS.status → settled`. No
processor call needed.

### EDGE-4: Amount mismatch between billing and payments
If the amount payments is asked to charge differs from the visit's finalized `total_gel`, settlement
refuses to charge and flags for reconciliation rather than charging a wrong amount (payments charges
exactly what billing finalized, service_mapping §6/payments).

### EDGE-5: Receipt email send fails after a successful charge
A failed receipt email (notifications) must not roll back or re-trigger the charge — settlement does
not block on notifications (Flow 1). The successful `PAYMENTS` / `settled` state stands; the email is
retried out-of-band.

## Out of Scope

- **OOS-1: Computing `VISITS.total_gel` and finalizing/voiding line items** — owned by billing (visit close / void line item); payments charges what billing finalizes (§10, service_mapping payments).
- **OOS-2: Refunds** — owned by `us_refund` (§10); this story only charges forward.
- **OOS-3: The card-on-file capture** — owned by `us_add_wallet` (§4).
- **OOS-4: The receipt email rendering/delivery** — owned by notifications (§M+4); this story only emits the `visit.settled` event.

## Flat Screens

| Screen | Purpose |
|---|---|
| (system) settlement — no mother-facing screen | Settlement runs at visit close; outcomes surface in reception's visit view |
| Reception: visit settled confirmation | Reception sees the visit marked settled with the charged total |
| Reception: payment-pending alert | Visit flagged `payment_pending`; prompts reception to resolve (alternate card / manual) |
| Reception: no-card-on-file notice | Visit can't auto-charge — mother has no wallet; collect a card or handle manually |

## Decisions log

### D-1: Exactly-once via visit-derived idempotency key
**Chosen: Charge keyed on an idempotency key derived from the visit id; webhooks validated + de-duplicated.**

Rationale (per locked product decision + §M+3.4): the wallet is charged exactly once per visit even
under retries, double close requests, and re-delivered processor webhooks. The visit id is the
natural idempotency anchor (one open visit per mother, §M+3.2).

Considered and rejected:
- App-level "already charged?" check only — loses under concurrency; rejected in favor of a unique `PAYMENTS.idempotency_key` constraint enforced at the DB.

### D-2: Retry-then-flag to payment_pending
**Chosen: Auto-retry a bounded number of times, then mark the visit `payment_pending` and surface to reception.**

Rationale (per locked product decision + §10): transient failures are retried; persistent failure
escalates to a human at reception rather than silently failing or blocking the visit.

Considered and rejected:
- Single attempt then fail — too brittle for transient processor/network blips.
- Unbounded retry — could loop forever; a bounded budget then human handoff is the §10 model.

### D-3: Payment failure never blocks child release
**Chosen: Child release / check-out is fully decoupled from settlement outcome.**

Rationale (per locked product decision + §10): safety is never gated on billing. A
`payment_pending` visit can still release the child; reception resolves payment separately.

### D-4: Audit every payment attempt
**Chosen: Every `PAYMENTS` attempt (succeeded or failed) writes an `AUDIT_LOG` entry, card data redacted.**

Rationale (per locked product decision + §M+2): every payment attempt and outcome is a mandatory
money-movement audit event.

## Open Questions for Product

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** The concrete idempotency-key API,
  webhook signature/validation scheme, retry budget tuned to the processor's behavior, and decline
  taxonomy all depend on the processor, which is **OPEN** (§M+4). This story sits `blocked-on-stack`
  until `/sdlc-research` + `/sdlc-stack` pick a GEL-capable, tokenizing processor with a documented
  idempotency + webhook story. ACs are written abstractly over a generic tokenizing processor.
- **Q-2: Retry budget + backoff values.** The exact retry count and timing before flagging
  `payment_pending` are deferred to tech/stack once processor behavior is known.
