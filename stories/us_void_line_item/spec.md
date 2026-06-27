---
story_id: us_void_line_item
title: Void a line item pre-settlement
status: needs-design
phase: "§10 — Settlement"
side: staff
service: billing
entities_touched: [LINE_ITEMS, VISITS, AUDIT_LOG]
state_machines_touched: ["LINE_ITEMS.voided_at (NULL → set)"]
complexity: small
created_at: 2026-06-26
epic: epic_visit_billing
derived_from: [C10]
---

# Void a line item pre-settlement

## User Story
As a **`reception_admin`** (operator), I want to void or correct a `LINE_ITEM` on a mother's tab
**before** the visit settles, so that mistaken or cancelled charges are removed from the total with a
required reason and a full audit trail (§9, §10, §M+2).

## Context & Business Value
§9 and §10 specify that **corrections before settlement are voids** (and after settlement are
refunds, which live with money movement in payments). A void must not destroy the record: it sets
`voided_at` / `voided_by`, captures a **reason**, and **excludes the item from the total** computed
at close (`us_close_visit` AC-1 sums only `voided_at IS NULL`). Because a void changes money on the
tab, it is fully audited with before/after state (§M+2). The pre-settlement boundary is the key
constraint — once the visit is settled, the correction path is a refund, not a void.

## Acceptance Criteria

### AC-1: Void a line item before settlement excludes it from the total
**Given** a `LINE_ITEMS` row with `voided_at IS NULL` on a `VISITS` row in `status = open`
**When** `reception_admin` voids it with a reason
**Then** `voided_at = now` and `voided_by = the reception_admin` are set;
**And** the item is excluded from `VISITS.total_gel` when the visit is finalized (`us_close_visit` AC-1 sums only non-voided items);
**And** the voided item remains visible on the tab as voided (it is not deleted).

### AC-2: A void reason is required
**Given** a void action
**When** `reception_admin` submits it
**Then** a **non-empty void reason** must be provided; a void with no reason is rejected and no change is made;
**And** the reason is captured for the audit record (AC-4).

### AC-3: Voiding after settlement is not allowed (refund path instead)
**Given** a `LINE_ITEMS` row on a `VISITS` row in `status = settled` (or `payment_pending`)
**When** `reception_admin` attempts to void it
**Then** the void is **rejected** with a message that post-settlement corrections are refunds, not voids — owned by payments (`us_refund`, §10);
**And** the line item is unchanged.

### AC-4: Every void is fully audited with before/after
**Given** any successful void
**When** it is applied
**Then** an `AUDIT_LOG` `line_item.voided` event is written with **before** (the item as a live charge) and **after** (the item voided, plus the reason and actor) — a money change, mandatory per §M+2.

### AC-5: Only an authorized operator may void; re-voiding is a no-op
**Given** the void action
**When** it is invoked
**Then** the requester must be a `reception_admin` (§3);
**And** voiding an already-voided line item (`voided_at` already set) is an idempotent no-op — it does not overwrite the original `voided_at` / `voided_by` / reason or write a second audit event.

## Edge Cases & Negative Scenarios

### EDGE-1: Void races with visit close (the pre/post-settlement boundary)
A void is submitted just as `us_close_visit` finalizes the total. The void only applies while the
visit is `open` (AC-1/AC-3); if the visit has moved to `settled` / `payment_pending`, the void is
rejected and the correction becomes a refund (payments). The void must not silently land on an
already-finalized tab.

### EDGE-2: Voiding an event-driven (service / childcare) line item
A void can target any `LINE_ITEMS` type, including `service` (from `booking.done`) and `childcare`
(from `custody.released`). Voiding the billing line item does **not** un-render the booking or reopen
the custody record — it only removes the charge from the tab; the producing record is unaffected.

### EDGE-3: Void with an empty or whitespace-only reason
A blank reason is rejected (AC-2); no `voided_at` is set and no audit event is written.

### EDGE-4: Double-void / concurrent void of the same item
Two void requests for the same line item: the first sets `voided_at`; the second is an idempotent
no-op (AC-5), preserving the original void metadata and not double-counting in audit.

## Out of Scope

- **OOS-1: Post-settlement refunds** — owned by payments (`us_refund`, §10); this story is strictly the **pre-settlement** void half of C10.
- **OOS-2: Posting / creating line items** — owned by `us_post_charges` (§9).
- **OOS-3: Finalizing the total / closing the visit** — owned by `us_close_visit` (§10); this story only marks items voided so they are excluded there.
- **OOS-4: Editing a charge's amount in place** — corrections are modeled as void (then re-post via `us_post_charges`), not in-place edits.

## Flat Screens

| Screen | Purpose |
|---|---|
| Open visit / tab | Tab listing line items with a void action on each non-voided pre-settlement item |
| Void line item (reason) | Capture the required void reason and confirm |
| Voided-item display | Shows a voided line item struck through / marked voided with its reason |

## Decisions log

### D-1: Corrections before settlement are voids; after settlement they are refunds
**Chosen: pre-settlement void here; post-settlement refund in payments (§9, §10)**

Rationale (per locked product decision): §9/§10 split corrections by the settlement boundary; voids
keep money math in billing while refunds (actual card reversals) live with money movement in
payments.

Considered and rejected:
- One unified "reverse charge" path across both sides — collapses the billing/payments boundary and
  mixes tab math with card refunds.

### D-2: Void is a soft mark with required reason, not a delete
**Chosen: set voided_at / voided_by + reason; exclude from total; keep the row (§M+2)**

Rationale (per locked product decision): a void changes money and must leave a before/after audit
trail (§M+2); deleting the row would erase the correction history.

Considered and rejected:
- Hard-delete the line item — loses auditability of what was charged then removed.
- Void without a reason — weakens the audit trail for a money change.

### D-3: Void is idempotent
**Chosen: re-voiding an already-voided item is a no-op (AC-5)**

Rationale: protects original void metadata under double-click / concurrent requests and avoids
duplicate audit noise.

Considered and rejected:
- Overwrite void metadata on re-void — loses the true first-void actor/time/reason.

## Open Questions for Product

- **Q-1: Void reason format.** Whether the reason is free text or a picklist of common reasons is a
  UX choice for `/sdlc-ux`.
- **Q-2: Who can void beyond reception.** Whether an admin/`nanuna` tier ever voids is deferred; v1
  scopes void to `reception_admin` (§3).
