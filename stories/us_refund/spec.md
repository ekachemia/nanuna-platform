---
story_id: us_refund
title: Issue a refund post-settlement
status: needs-design
phase: "§10 — Settlement"
side: staff
service: payments
entities_touched: [REFUNDS, PAYMENTS, AUDIT_LOG]
state_machines_touched:
  - "REFUNDS.status (pending → succeeded | pending → failed)"
complexity: small
blocked_on: stack
created_at: 2026-06-26
epic: epic_wallet_payments
derived_from: [C10]
---

# Issue a refund post-settlement

## User Story
As **reception (`reception_admin`) or an admin**, I want to refund a settled charge — in full or
for a specific amount — back to the mother's card, so that I can correct an overcharge or honor a
service issue after the visit has already been paid, with a clear audited record.

## Context & Business Value
After a visit has settled, money has already moved to the card; the only way to give it back is a
**refund** (§10). This is distinct from a **void**, which corrects a line item *before* settlement
and is owned by billing (`us_void_line_item`). A refund reverses a `succeeded` `PAYMENTS` charge,
supports both **full** (the whole visit) and **partial** (a specific amount / line item value)
reversals, creates a `REFUNDS` row linked to the original payment, and is audited (§10, §M+2).
Refund money moves through the same processor as the original charge — which is undecided (§M+4) —
so ACs are written abstractly over a generic tokenizing processor.

## Acceptance Criteria

### AC-1: Full refund of a settled charge
**Given** a `PAYMENTS` row with `status = succeeded` for a visit
**When** reception/admin issues a full refund
**Then** a `REFUNDS` row is created linked to that `payment_id` with `amount_gel = PAYMENTS.amount_gel` (full, in **GEL**, §M+1), a `reason`, and `created_by` = the acting operator;
**And** the reversal is sent to the processor against the original charge's reference;
**And** on processor confirmation `REFUNDS.status` transitions `pending → succeeded`;
**And** an `AUDIT_LOG` `refund.issued` event is written (actor = operator; amount + reason recorded, card data redacted, §M+2).

### AC-2: Partial refund of a specific amount
**Given** a `succeeded` `PAYMENTS` row of `total_gel`
**When** reception/admin issues a partial refund for an amount less than the remaining refundable balance (a specific amount or a line-item value)
**Then** a `REFUNDS` row is created for that partial `amount_gel`, linked to the `payment_id`, with `reason` and `created_by`;
**And** the partial reversal is sent to the processor and on confirmation `REFUNDS.status → succeeded`;
**And** an `AUDIT_LOG` `refund.issued` event is written (§M+2).

### AC-3: Refunds cannot exceed the original charge
**Given** a settled payment and any prior `succeeded` refunds against it
**When** a refund is requested whose amount would push total refunded above `PAYMENTS.amount_gel`
**Then** the refund is rejected with a clear "exceeds refundable balance" message;
**And** no `REFUNDS` row in a chargeable state is created;
**And** no reversal is sent to the processor.

### AC-4: Refund is only allowed post-settlement
**Given** a visit that has **not** settled (no `succeeded` `PAYMENTS` row — e.g. `open` or `payment_pending`)
**When** an operator attempts a refund
**Then** the action is refused with guidance to use a pre-settlement **void** instead (owned by billing `us_void_line_item`);
**And** no `REFUNDS` row is created. *(§10: corrections before settlement are voids; after settlement, refunds.)*

### AC-5: Refunds are restricted to operator roles
**Given** the refund action
**When** it is invoked
**Then** only `reception_admin` or `admin` may issue it (a mother cannot self-refund);
**And** `REFUNDS.created_by` records the authenticated operator (§3, §M+2).

### AC-6: Processor failure leaves a recorded failed refund
**Given** a refund sent to the processor
**When** the processor declines or errors the reversal
**Then** `REFUNDS.status` is `failed`, no money has moved, and the operator sees a clear failure with the ability to retry;
**And** an `AUDIT_LOG` `refund.failed` event is written (§M+2).

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent refunds that together exceed the balance
Two partial refunds for the same payment are issued simultaneously, each individually valid but
together exceeding `PAYMENTS.amount_gel`. The refundable-balance check must be enforced
atomically (sum of `succeeded` + in-flight refunds) so the two cannot both succeed past the
original charge. *(Same DB-enforced discipline as the §M+3 races, applied to refund totals.)*

### EDGE-2: Refund de-duplication / double-click
Submitting the same refund twice (double-click, retry) must not create two reversals — the refund
request carries an idempotency anchor so a duplicate is a no-op returning the existing `REFUNDS`
result.

### EDGE-3: Refund against a payment that was itself disputed/charged back
A refund on a charge that the processor has already reversed via dispute/chargeback must not
double-refund; the refundable balance accounts for processor-side reversals where the processor
reports them. (Concrete handling deferred to tech/stack once the processor is known.)

### EDGE-4: Partial refunds that sum to the full amount
A sequence of partial refunds that together equal `PAYMENTS.amount_gel` is allowed (fully refunded
via parts); any further refund is rejected per AC-3.

## Out of Scope

- **OOS-1: Pre-settlement corrections (voids)** — owned by billing `us_void_line_item`; refunds are post-settlement only (§10).
- **OOS-2: The original settlement charge** — owned by `us_settle_visit` (§10).
- **OOS-3: Recomputing or re-issuing line items / re-settling** — a refund returns money; it does not re-open or re-settle the visit.
- **OOS-4: Mother-initiated refund requests / self-service refunds** — operator-only in v1 (§3).

## Flat Screens

| Screen | Purpose |
|---|---|
| Settled visit / payment detail | Operator view of a settled payment with a "refund" action and refundable balance |
| Issue refund (full / partial) | Choose full or a specific amount/line item; enter reason |
| Refund confirmation | Confirms the refund was issued and shows updated refundable balance |
| Refund failed | Processor declined/errored the reversal; retry action |
| Refund-not-allowed notice | Visit not settled — directs operator to use a void instead |

## Decisions log

### D-1: Full and partial refunds both supported
**Chosen: Reception/admin may refund the whole visit or a specific amount / line-item value.**

Rationale (per locked product decision + §10): post-settlement corrections range from a full
goodwill reversal to a single mistaken charge, so both full and partial reversals are needed.

Considered and rejected:
- Full-only refunds — too coarse for single-line corrections.

### D-2: Refunds are post-settlement only; pre-settlement is a void
**Chosen: Refund requires a `succeeded` payment; pre-settlement corrections are voids (billing).**

Rationale (per locked product decision + §10): the §10 model cleanly separates voids (before money
moves, in billing) from refunds (after money moves, in payments). This story owns only the latter.

### D-3: Operator-only, fully audited
**Chosen: Only `reception_admin`/`admin` issue refunds; every refund + outcome writes `AUDIT_LOG`.**

Rationale (per locked product decision + §3 / §M+2): refunds move money and are a mandatory audit
event; mothers cannot self-refund.

## Open Questions for Product

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** Whether the processor supports
  native partial reversals, how chargebacks/disputes are reported, refund settlement latency, and the
  reversal API shape all depend on the processor, which is **OPEN** (§M+4). This story sits
  `blocked-on-stack` until `/sdlc-research` + `/sdlc-stack` pick a GEL-capable, tokenizing processor.
  ACs are written abstractly over a generic tokenizing processor.
- **Q-2: Refund reason taxonomy.** Whether `REFUNDS.reason` is free text or a fixed enum (for
  reconciliation/reporting) is deferred to tech.
