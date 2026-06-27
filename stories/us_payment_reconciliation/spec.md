---
story_id: us_payment_reconciliation
title: Payment reconciliation view
status: needs-design
phase: "§10 — Settlement"
side: staff
service: payments
entities_touched: [PAYMENTS, REFUNDS]
state_machines_touched: []
complexity: small
blocked_on: stack
created_at: 2026-06-26
epic: epic_wallet_payments
derived_from: [C9]
---

# Payment reconciliation view

## User Story
As **reception (`reception_admin`)**, I want a read-only view of the day's payments and refunds with
filters and daily totals, so that I can reconcile Nanuna's takings against the processor's report at
end of day without any risk of moving money.

## Context & Business Value
Reconciliation closes the loop on settlement (§10): reception needs to see what was actually charged
and refunded — `PAYMENTS` and `REFUNDS` — to balance the day's takings against the processor. This is
a pure **read-only** view: it lists existing rows with filters and computes totals; it **never** moves
money or mutates any payment/refund/visit state. It is the lowest-priority story in the epic. It
reads payment data captured by `us_settle_visit` and `us_refund`; the underlying processor is
undecided (§M+4) but reconciliation reads Nanuna's own `PAYMENTS`/`REFUNDS` rows, so it is processor-
agnostic at the data layer.

## Acceptance Criteria

### AC-1: List payments and refunds with outcomes
**Given** an authenticated `reception_admin`
**When** she opens the reconciliation view
**Then** she sees a list of `PAYMENTS` rows (visit, `amount_gel` in **GEL** §M+1, `status ∈ {pending, succeeded, failed}`, `attempt_count`, timestamp) and `REFUNDS` rows (linked payment, `amount_gel`, `status`, `reason`, `created_by`, timestamp);
**And** the view is strictly **read-only** — it presents no action that creates, charges, or reverses anything.

### AC-2: Filter by date and status
**Given** the reconciliation list
**When** reception applies a date filter (e.g. a specific day) and/or a status filter (succeeded / failed / pending)
**Then** the list shows only the matching `PAYMENTS` / `REFUNDS` rows.

### AC-3: Daily totals for reconciliation
**Given** a selected date (or date range)
**When** the view renders
**Then** it shows aggregate totals in **GEL** — total charged (sum of `succeeded` payments), total refunded (sum of `succeeded` refunds), and net takings (charged − refunded) — so reception can balance against the processor's report.

### AC-4: No money movement and no state change
**Given** any interaction with this view
**When** reception filters, sorts, or paginates
**Then** no `PAYMENTS`, `REFUNDS`, or `VISITS` row is created or modified; no charge or reversal is sent to the processor (read-only, §10).

### AC-5: Restricted to operator roles
**Given** the reconciliation view
**When** it is accessed
**Then** only `reception_admin`/`admin` may view it (a mother cannot see other mothers' payments; operators are authorized to read across mothers within their duties, §3).

## Edge Cases & Negative Scenarios

### EDGE-1: No payments for the selected day
A date filter with no matching rows shows an empty state with zeroed totals (0 GEL charged /
refunded / net), not an error.

### EDGE-2: Pending / in-flight payments at the moment of reconciliation
Rows with `status = pending` (a settlement still resolving, or a `payment_pending` visit) are shown
but **excluded** from the "charged" / net totals so the totals reflect only confirmed money movement;
pending counts are surfaced separately so reception knows what is unresolved.

### EDGE-3: Failed attempts inflating the row count
A visit with several `failed` `PAYMENTS` attempts before a `succeeded` one shows all attempts in the
list (audit transparency) but counts only the `succeeded` amount once in totals.

### EDGE-4: Refunds spanning a different day than the original charge
A refund issued on a later day is attributed to the day it occurred for that day's totals (refunds
counted on their own date), so each day reconciles independently.

## Out of Scope

- **OOS-1: Issuing refunds** — owned by `us_refund`; this view is read-only.
- **OOS-2: Charging / settling** — owned by `us_settle_visit`; no money movement here.
- **OOS-3: Exporting / accounting integration** (CSV export, ledger sync) — not in v1; on-screen reconciliation only.
- **OOS-4: Cross-location reconciliation** — single location in v1 (§3); no `location_id` scope yet.

## Flat Screens

| Screen | Purpose |
|---|---|
| Reconciliation list | Read-only list of `PAYMENTS` + `REFUNDS` with status, amount, timestamp |
| Filters (date / status) | Narrow the list by day and outcome |
| Daily totals summary | Total charged, total refunded, net takings in GEL; pending shown separately |
| Empty state | "No payments for this day" with zeroed totals |

## Decisions log

### D-1: Read-only — no money movement
**Chosen: Reconciliation is a pure read-only view of `PAYMENTS`/`REFUNDS`; it never mutates state.**

Rationale (per locked product decision): reconciliation is about *seeing* and *balancing* the day's
takings, not acting on them. Charging is `us_settle_visit`; refunding is `us_refund`.

### D-2: Filters + daily totals
**Chosen: Date and status filters with charged / refunded / net daily totals.**

Rationale (per locked product decision): these are the minimum tools reception needs to balance
against the processor's end-of-day report.

### D-3: Operator-only
**Chosen: Only `reception_admin`/`admin` may view reconciliation.**

Rationale (§3): operators are authorized to read across mothers within their duties; mothers see only
their own payment outcomes (in their own screens), never the reconciliation roll-up.

## Open Questions for Product

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** While this view reads Nanuna's own
  `PAYMENTS`/`REFUNDS` rows (processor-agnostic), true reconciliation balances against the processor's
  settlement report, whose format/availability depends on the processor — **OPEN** (§M+4). This story
  sits `blocked-on-stack` until `/sdlc-research` + `/sdlc-stack` pick the processor. ACs are written
  abstractly over a generic tokenizing processor.
- **Q-2: Export / accounting handoff.** Whether reconciliation eventually needs CSV export or a sync
  to external accounting is deferred beyond v1.
