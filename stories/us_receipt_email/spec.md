---
story_id: us_receipt_email
title: Settlement receipt email
status: needs-design
phase: "§10 — Settlement"
side: system
service: notifications
entities_touched: [NOTIFICATIONS, AUDIT_LOG]
state_machines_touched: ["NOTIFICATIONS.status (queued → sent | failed)"]
complexity: small
created_at: 2026-06-26
epic: epic_notifications
derived_from: [C12]
---

# Settlement receipt email

## User Story
As **Nanuna's notification system** (event-driven, no human actor), I want to email a mother an
itemized receipt when her visit settles successfully, so that she has a clear, VAT-inclusive record
of everything she was charged — services, metered childcare, café, and retail — for the day.

## Context & Business Value
Settlement is the system's most important state change: when the mother leaves, `reception_admin`
closes the visit, the wallet is auto-charged the VAT-inclusive total, and §10 states "an email
receipt is sent on successful settlement (§M+4)." This story is the *delivery* counterpart of that
trigger, owned by `billing`/`payments`: it consumes the settled-visit event and emails an itemized
receipt covering all `LINE_ITEMS` `type ∈ {service, childcare, cafe, retail}` with the
VAT-inclusive `total_gel` in GEL (§M+1: all money is GEL; prices are VAT-inclusive at the Georgia
standard rate). Each send is recorded in `NOTIFICATIONS` (§M). Receipt delivery never gates
settlement — `notifications` is a leaf service nothing depends on synchronously (§10 settlement
"does not block on notifications").

## Acceptance Criteria

### AC-1: Successful settlement triggers a receipt email
**Given** billing/payments has settled a visit (VISIT `status` → `settled`, §M) and published the settled event (`payments.visit.settled`)
**When** the notification system consumes that event
**Then** it renders an itemized receipt email and submits it for delivery to the mother;
**And** a `NOTIFICATIONS` row is created (`kind = settlement_receipt`, `mother_id`, `to_email`, `status`, `sent_at`).

### AC-2: Receipt is itemized across all line-item types, VAT-inclusive, in GEL
**Given** the settled VISIT and its non-voided `LINE_ITEMS`
**When** the receipt is rendered
**Then** the body lists each charge grouped/labelled by `type ∈ {service, childcare, cafe, retail}` with each `amount_gel`;
**And** it shows the VAT-inclusive `total_gel` matching the amount actually charged to the wallet (§10, §M+1 — "prices are VAT-inclusive", "no tips in v1");
**And** all amounts are displayed in **GEL (₾)** (§M+1 — all money is GEL in v1).

### AC-3: Voided line items are excluded
**Given** the visit had line items voided before settlement (`voided_at` set, §10 voids)
**When** the receipt is rendered
**Then** voided line items are **not** listed and do not contribute to the displayed total — the receipt reflects exactly what was settled.

### AC-4: Successful send is recorded; failure is recorded, not silently dropped
**Given** the receipt is submitted to the provider
**When** the provider accepts it
**Then** the `NOTIFICATIONS` row is marked `status = sent` with `sent_at`;
**And** an `AUDIT_LOG` entry is written for the send (actor = system, `entity = NOTIFICATIONS`, §M+2).
**When** the provider rejects/errors
**Then** the row is marked `status = failed` and surfaced for retry/operator visibility — the visit stays `settled` regardless (delivery failure never reverses a settlement).

### AC-5: Idempotent, de-duplicated sends
**Given** the settled event is delivered more than once (at-least-once delivery)
**When** a `settlement_receipt` for that `visit_id` has already been sent
**Then** no duplicate receipt is sent; the redundant trigger is a no-op against the existing `NOTIFICATIONS` row. *(Mirrors the exactly-once discipline §M+3.4 applies to the settlement charge itself.)*

## Edge Cases & Negative Scenarios

### EDGE-1: Settlement ends in payment_pending, not settled
A visit that fails to charge is marked `payment_pending` (§10 charge-failure handling), **not**
`settled`. No receipt is sent — the receipt fires only on the successful `settled` event.

### EDGE-2: Provider timeout / transient outage
The receipt send times out → `status = failed`, eligible for retry; a later retry transitions the
existing row `queued → sent` rather than inserting a duplicate. Settlement is unaffected.

### EDGE-3: Duplicate settled event (at-least-once)
The same `payments.visit.settled` arrives twice. Per AC-5 exactly one receipt is sent; concurrent
duplicate processing must not double-insert a `sent` `NOTIFICATIONS` row for the same `visit_id`.

### EDGE-4: Refund issued after settlement
A post-settlement refund is issued (§10 refunds, `REFUNDS`). The original receipt is historical and
unchanged; refund notification (if any) is out of scope for this story.

### EDGE-5: Hard bounce / invalid recipient
Provider reports the address undeliverable → `status = failed` with bounce reason; not retried
indefinitely. The visit remains settled.

## Out of Scope

- **OOS-1: Computing the visit total, VAT, voids, and the wallet charge** — owned by `billing`/`payments` (§10, §M+3.4); `VISITS`, `LINE_ITEMS`, `PAYMENTS` are their tables. This story reads the settled result to render the receipt, it does not compute money.
- **OOS-2: Refund notifications and refund processing** — owned by payments (§10 refunds, `REFUNDS`); not this story.
- **OOS-3: Choosing the email provider** — undecided (§M+4); resolved in `/sdlc-stack` (Q-1).
- **OOS-4: SMS / in-app / push receipts and PDF/printed receipts** — not in v1; email only (§M+4).

## Flat Screens

This is an event-driven backend story (`side: system`); there is **no interactive UI**. The only
human-visible surface is the rendered receipt email, plus an internal send-status indicator.

| Screen | Purpose |
|---|---|
| Settlement receipt email (rendered) | The transactional email body: itemized charges by type (service/childcare/café/retail) with the VAT-inclusive `total_gel` in GEL |
| Send-status indicator (internal) | The `NOTIFICATIONS` row status (`queued`/`sent`/`failed`) for support visibility — not a mother-facing screen |

## Decisions log

### D-1: Itemized, VAT-inclusive receipt on successful settlement only
**Chosen: On successful settlement, email an itemized receipt (services, metered childcare, café, retail) with VAT-inclusive totals in GEL.**

Rationale (per locked decision): "on successful settlement, email the mother an ITEMIZED receipt
(services, metered childcare, café, retail; VAT-inclusive totals in GEL). Consumes the settled
event (`payments.visit.settled` / billing). Record `NOTIFICATIONS` row." Aligns with §10
("an email receipt is sent on successful settlement") and §M+1 (GEL, VAT-inclusive, no tips).

### D-2: Delivery owned here; money/settlement owned by billing/payments
**Chosen: This story owns rendering/delivery/send-logging; billing/payments own the visit, totals, and the charge.**

Rationale (per epic): email delivery is concentrated in the `notifications` leaf service; settlement
must not block on notifications (§10, Flow 1 in service_mapping).

## Open Questions for Product

- **Q-1: Transactional email provider (§M+4).** Undecided; chosen in `/sdlc-stack`. Templating,
  from-address, and bounce handling depend on it.
- **Q-2: Settled event source/shape.** The locked decision names `payments.visit.settled` / billing;
  service_mapping Flow 1 fans out `notifications: visit.settled` from billing. Tech to confirm the
  exact publisher and payload (whether the receipt reads line items from billing or they ride the
  event).
- **Q-3: Receipt line-item grouping/formatting.** Whether childcare shows metered minutes and
  whether VAT is shown as a separate line (§M+1 notes VAT is "not line-itemed") — deferred to
  tech/UX.
