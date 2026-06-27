---
story_id: us_close_visit
title: Close visit & finalize the tab
status: needs-design
phase: "§10 — Settlement"
side: staff
service: billing
entities_touched: [VISITS, LINE_ITEMS, CUSTODY_RECORDS, AUDIT_LOG]
state_machines_touched: ["VISITS.status (open → payment_pending|settled, via settlement)"]
complexity: medium
created_at: 2026-06-26
epic: epic_visit_billing
derived_from: [C5, C10]
---

# Close visit & finalize the tab

## User Story
As a **`reception_admin`** (operator, at the desk), I want to close a mother's open `VISIT` and
finalize her tab when she leaves, so that all of her non-voided charges are summed into one
VAT-inclusive total and handed to payments for a single auto-charge to her wallet.

## Context & Business Value
Close is the act that ends the **visit spine** (§1, §10): when the mother leaves, `reception_admin`
closes the visit, billing finalizes the tab, and settlement charges the wallet exactly once. Billing
**computes what is owed** — it sums the non-voided `LINE_ITEMS` into a VAT-inclusive
`VISITS.total_gel` (§M+1: GEL, VAT-inclusive, no tips) — while the actual charge is collected by
payments (`us_settle_visit`), keeping money movement out of billing. Crucially, **close is a safety
gate**: §10 forbids closing while any child is still in care, so this story enforces that every
`CUSTODY_RECORD` on the visit is released first.

## Acceptance Criteria

### AC-1: Closing finalizes the VAT-inclusive total from non-voided line items
**Given** a `VISITS` row in `status = open` whose children (if any) are all released
**When** `reception_admin` closes the visit
**Then** billing sums every `LINE_ITEMS` row on the visit with `voided_at IS NULL` into `VISITS.total_gel` (GEL, **VAT-inclusive**, **no tips** — §M+1);
**And** voided line items are excluded from the total;
**And** the visit is marked closed (`closed_at = now`, `closed_by = the reception_admin`) and moved into settlement;
**And** an `AUDIT_LOG` `visit.closed` event is written with before/after (actor = the reception_admin, §M+2).

### AC-2: Close triggers settlement (cross-service to payments), not a charge in billing
**Given** a visit being closed with a finalized `total_gel`
**When** close completes
**Then** billing triggers settlement of the visit's `total_gel` against the mother's wallet via payments (`us_settle_visit`) — billing **does not** move money itself;
**And** the settlement carries an idempotency key derived from the visit so the wallet is charged exactly once even under retries (§M+3.4, owned by payments);
**And** the post-charge `VISITS.status` (`settled` vs `payment_pending`) is set by the settlement outcome (payments), not by billing.

### AC-3: Close is blocked while any child is still in care (safety gate, §10)
**Given** a `VISITS` row in `status = open` that has at least one `CUSTODY_RECORD` in `status = in_care`
**When** `reception_admin` attempts to close the visit
**Then** the close is **rejected** with a clear "release all children first" message naming the children still in care (cross-ref childcare §7/§8/§10);
**And** the visit stays `open`, no total is finalized, and no settlement is triggered;
**And** no `visit.closed` `AUDIT_LOG` event is written.

### AC-4: A visit with no line items closes to a zero total
**Given** an `open` visit with no non-voided `LINE_ITEMS` (mother visited but nothing was charged)
**When** `reception_admin` closes it
**Then** `VISITS.total_gel = 0`; the visit closes and settlement is triggered for `0` (a no-op charge per payments);
**And** the `visit.closed` audit event records the zero total.

### AC-5: Only an authorized operator may close, and only an open visit can be closed
**Given** the close action
**When** it is invoked
**Then** the requester must be a `reception_admin` (§3);
**And** the visit must currently be `status = open` — closing a visit already in `settled` or `payment_pending` is a no-op (idempotent) and does not re-trigger settlement or re-sum the total.

## Edge Cases & Negative Scenarios

### EDGE-1: Child still in care blocks close (the §10 safety invariant)
The most important negative path: a child whose `CUSTODY_RECORD.status = in_care` blocks close
(AC-3). Safety release stays an explicit act (§7); billing never closes around an open custody
record. Note §10's converse rule — payment failure does **not** block child release — but that is
the other direction and out of scope here.

### EDGE-2: Concurrent close requests for the same visit
Two reception sessions (or a double-click) close the same open visit at once. The total is finalized
and settlement is triggered **once**; the loser observes the visit already moved out of `open` and
treats it as a no-op (AC-5). The visit-derived idempotency key (§M+3.4) guarantees the wallet is not
charged twice.

### EDGE-3: A line item is voided in the same window as close
If a void lands just before close, the finalized total reflects the void (only `voided_at IS NULL`
items sum, AC-1). After close/settlement, corrections are refunds, not voids (owned by payments
`us_refund`, see us_void_line_item OOS).

### EDGE-4: Settlement charge fails downstream
If payments cannot charge the wallet after retries, payments marks the visit `payment_pending` and
surfaces it to reception (§10). Billing's close still succeeded (total finalized, visit closed); the
failure handling lives in payments, not this story.

### EDGE-5: Closing an already-closed/settled visit
Re-invoking close on a `settled` or `payment_pending` visit is idempotent (AC-5): no re-sum, no
second settlement, no duplicate audit event.

## Out of Scope

- **OOS-1: The wallet charge itself, retry-then-flag, exactly-once mechanics** — owned by payments (`us_settle_visit`, §10, §M+3.4). Billing only triggers and passes the total + idempotency key.
- **OOS-2: Releasing children / closing custody records** — owned by childcare (§7); this story only *checks* that none are still `in_care`.
- **OOS-3: Post-settlement refunds** — owned by payments (`us_refund`, §10); pre-settlement voids are owned by `us_void_line_item`.
- **OOS-4: The settlement email receipt** — owned by notifications (§M+4), fired off the settlement event.

## Flat Screens

| Screen | Purpose |
|---|---|
| Open visit / tab review | Reception reviews the visit's line items and VAT-inclusive total before closing |
| Close visit confirmation | Confirm close → finalize tab → trigger settlement |
| Children-still-in-care blocker | Lists children still `in_care` and blocks close until released (AC-3) |
| Settlement outcome | Shows settled vs payment_pending result returned from payments |

## Decisions log

### D-1: Billing finalizes the total; payments collects the money
**Chosen: billing sums non-voided line items into VISITS.total_gel and triggers settlement; payments charges (§10, §M+1)**

Rationale (per locked product decision): the service split (service_mapping) puts *what is owed* in
billing and *moving money* in payments. Close finalizes and hands off — it never charges.

Considered and rejected:
- Billing charges the wallet directly — collapses the billing/payments boundary and pulls PCI /
  processor concerns into the spine service.

### D-2: Close is blocked while any child is still in care
**Chosen: hard block until every CUSTODY_RECORD on the visit is released (§10)**

Rationale (per locked product decision): §10 + the §9-resolved note — child-in-care **blocks visit
close**. Safety release is an explicit act and must precede tab finalization.

Considered and rejected:
- Auto-release children at close — silently ending custody would break the safety chain of custody
  (§7/§M+2); release must be deliberate.
- Warn-but-allow close — defeats the safety guarantee.

### D-3: Total is VAT-inclusive, GEL, no tips
**Chosen: sum non-voided line items as a VAT-inclusive GEL total, no tip line (§M+1)**

Rationale (per locked product decision): §M+1 — all money is GEL, prices are VAT-inclusive (not
line-itemed separately), and there are no tips in v1.

Considered and rejected:
- Adding VAT as a separate computed line — §M+1 says prices already include VAT; double-listing it
  would mis-state the tab.

## Open Questions for Product

- **Q-1: payment_pending desk workflow.** How reception resolves a `payment_pending` visit
  (alternate card, manual handling) is owned by payments; flagged so the close UX links to it.
- **Q-2: Settlement trigger mechanism.** Whether billing calls payments synchronously at close or
  emits an event (e.g. `billing.visit.closed`) consumed by payments is a tech/integration choice for
  `/sdlc-tech`.
