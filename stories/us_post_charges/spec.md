---
story_id: us_post_charges
title: Post charges to the tab
status: needs-design
phase: "§9 — Café & retail charges"
side: staff
service: billing
entities_touched: [LINE_ITEMS, VISITS, CATALOG_ITEMS, AUDIT_LOG]
state_machines_touched: []
complexity: small
created_at: 2026-06-26
epic: epic_visit_billing
derived_from: [C8]
---

# Post charges to the tab

## User Story
As a **`reception_admin`** (operator), I want to post café and retail charges to a mother's open
`VISIT`, and have service and childcare charges arrive automatically from the other services, so
that every charge — whoever produced it — lands on the one open tab as a `LINE_ITEM` (§1, §9).

## Context & Business Value
The visit accrues **every** line item regardless of which service produced it (§1; service_mapping:
"producers feed line items via events/calls"). This story owns the two ways a `LINE_ITEM` lands on
the open `VISIT`: (1) the **reception-posted** café/retail path — `reception_admin` posts `cafe` /
`retail` items priced from `CATALOG_ITEMS` (§9, §M+1); and (2) **receiving event-driven charges** —
`service` line items from scheduling (`booking.done`, Flow 3) and `childcare` line items from
childcare (`custody.released`, Flow 2). All four `LINE_ITEMS.type` values (`service`, `childcare`,
`cafe`, `retail`) thus attach here, on the single open visit.

## Acceptance Criteria

### AC-1: Reception posts a café/retail charge to the open visit
**Given** a mother with a `VISITS` row in `status = open` and an `active` `CATALOG_ITEMS` row
**When** `reception_admin` posts that catalog item to the mother's tab (with an optional quantity)
**Then** a `LINE_ITEMS` row is created on the open visit with `type = cafe` or `type = retail` (matching the item `kind`), `source_ref = catalog_item_id`, a `description`, and `amount_gel` captured from the item's `price_gel` (GEL, VAT-inclusive — §M+1);
**And** an `AUDIT_LOG` `line_item.posted` event is written for the charge (money change — §M+2);
**And** the new charge appears on the open visit's tab.

### AC-2: A service line item arrives automatically from scheduling (booking.done)
**Given** a mother with an `open` `VISITS` row
**When** scheduling emits `scheduling.booking.done` for a rendered service on that visit (Flow 3)
**Then** billing creates a `LINE_ITEMS` row with `type = service`, `source_ref = booking_id`, and `amount_gel` from the service price;
**And** the charge attaches to the mother's open visit;
**And** an `AUDIT_LOG` entry records the system-posted service charge (§M+2).

### AC-3: A childcare line item arrives automatically from childcare (custody.released)
**Given** a mother with an `open` `VISITS` row
**When** childcare emits `childcare.custody.released` with computed metered minutes/`billed_gel` for a released child (Flow 2, §8)
**Then** billing creates a `LINE_ITEMS` row with `type = childcare`, `source_ref = custody_id`, and `amount_gel` = the childcare `billed_gel` (computed once by childcare from authoritative timestamps — §8/§M+3.4);
**And** the charge attaches to the mother's open visit;
**And** an `AUDIT_LOG` entry records the system-posted childcare charge.

### AC-4: Charges can only be posted to an open visit by an authorized actor
**Given** the charge-posting paths
**When** a charge is posted
**Then** reception-posted café/retail requires a `reception_admin` (§3) and a deactivated catalog item cannot be posted (only `active` items, per `us_cafe_retail_catalog`);
**And** every charge — reception or event-driven — attaches to a `VISITS` row in `status = open`; there is no posting to a `settled` / `payment_pending` visit.

## Edge Cases & Negative Scenarios

### EDGE-1: No open visit exists when a charge arrives
A `booking.done` / `custody.released` event (or a reception post) arrives for a mother with no `open`
visit. Per §6 a visit must be opened first (`us_open_visit`); the charge cannot attach to a closed or
absent visit. Tech defines the handling (reject vs. hold/error-surface) — flagged so it isn't lost.

### EDGE-2: Duplicate event delivery (idempotency on event-driven charges)
Scheduling or childcare may deliver `booking.done` / `custody.released` more than once. The same
source event must not create two `LINE_ITEMS` for one booking/custody record — de-duplicate on
`source_ref` (aligned with the exactly-once discipline of §M+3.4). The reception-posted café/retail
path is an explicit operator action and may legitimately post the same item twice (two coffees).

### EDGE-3: Posting against a visit that just closed (race with us_close_visit)
A reception post or an event lands as the visit is being closed. Only an `open` visit accepts charges
(AC-4); a charge that loses the race to close is rejected/surfaced rather than landing on a finalized
tab. Post-close corrections are refunds (payments), not new charges.

### EDGE-4: Posting a deactivated or unpriced catalog item
A `CATALOG_ITEMS` row with `active = false` (or missing price) cannot be posted; reception is shown
only active priced items (`us_cafe_retail_catalog` AC-4).

## Out of Scope

- **OOS-1: Producing the service charge** (booking lifecycle, rendering) — owned by scheduling (§5); this story only *receives* `booking.done` into a line item.
- **OOS-2: Computing childcare metered minutes / billed_gel** — owned by childcare (§8, Flow 2); this story only *receives* `custody.released` into a line item.
- **OOS-3: Managing the café/retail catalog** — owned by `us_cafe_retail_catalog` (§9).
- **OOS-4: Voiding / correcting a posted charge** — owned by `us_void_line_item` (§10); **finalizing the total** — owned by `us_close_visit` (§10).

## Flat Screens

| Screen | Purpose |
|---|---|
| Open visit / tab | Live tab showing all line items (service, childcare, café, retail) on the open visit |
| Post café/retail charge | Picker of active CATALOG_ITEMS + quantity → post to the tab |
| Charge posted confirmation | Confirms the line item was added to the tab |

## Decisions log

### D-1: All four line-item types accrue to the one open visit
**Chosen: reception posts cafe/retail; service & childcare arrive via events into the same VISIT (§1, Flows 2 & 3)**

Rationale (per locked product decision): §1 makes the visit the spine that every charge accrues to;
service_mapping has producers (scheduling, childcare) feed line items via events. This story is the
single attach point.

Considered and rejected:
- Each producing service owns its own charges separately — fragments the tab and breaks the
  single-spine settlement model.

### D-2: This story is the consumer of booking.done and custody.released
**Chosen: billing consumes scheduling.booking.done → service line item; childcare.custody.released → childcare line item (Flows 2 & 3)**

Rationale (per locked product decision): the spec brief locks the event-driven feeds as part of this
story's receiving side, with amounts computed by the producers.

Considered and rejected:
- Reception manually posts service/childcare too — duplicates work the producing services already
  did and risks divergence from booking/metering truth.

### D-3: Capture amount_gel at posting time; de-dupe event-driven charges on source_ref
**Chosen: line item amount is captured when posted; event charges de-duplicated by source_ref**

Rationale: protects the tab from later catalog edits (`us_cafe_retail_catalog` D-3) and from
duplicate event delivery (§M+3.4 exactly-once discipline).

Considered and rejected:
- Recompute amounts from the catalog/source at read time — would let later edits silently change a
  posted tab.

## Open Questions for Product

- **Q-1: Quantity vs. one row per unit.** Whether café/retail posts carry a `quantity` field or write
  one `LINE_ITEMS` row per unit is a schema choice for `/sdlc-tech`.
- **Q-2: Handling charges with no open visit (EDGE-1).** The exact reject/hold behavior for an event
  arriving with no open visit is deferred to `/sdlc-tech` integration design.
