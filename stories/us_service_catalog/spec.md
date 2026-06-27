---
story_id: us_service_catalog
title: Manage the service catalog
status: needs-design
phase: "§5 — Booking"
side: staff
service: scheduling
entities_touched: [SERVICES, BOOKINGS, AUDIT_LOG]
state_machines_touched: ["SERVICES.active (active → inactive)"]
complexity: small
created_at: 2026-06-26
epic: epic_service_booking
derived_from: [C3]
---

# Manage the service catalog

## User Story
As a **reception_admin** (operator), I want to create and maintain the catalog of bookable
treatments — their category, default-duration hint, price, and active flag — so that mothers and
reception have an accurate, priced list of services to book against (§5).

## Context & Business Value
The catalog is the source of bookable treatments that every booking story (`us_book_appointment`,
`us_walk_in_booking`) selects from, and the price that becomes a `service` line item on the visit
at render (§5, §M+1). It realizes **C3 — Service catalog & resources**. Because durations are
**variable / set per booking**, the catalog's `default_duration_min` is a **hint only** (§5) — it
seeds the booking form but does not fix any slot. Prices are **VAT-inclusive** (§M+1, §10), so the
`price_gel` entered here is the final amount charged.

## Acceptance Criteria

### AC-1: Create a service
**Given** a `reception_admin` is authenticated
**When** they submit a new service with `name`, `category ∈ {hair, nail, facial, wellness}`, a `default_duration_min` hint, and a VAT-inclusive `price_gel`
**Then** a `SERVICES` row is created with `active = true`;
**And** the entered `price_gel` is treated as VAT-inclusive (§M+1 — no separate tax line);
**And** an `AUDIT_LOG` `service.created` event is written (actor = the operator; before = null, after = the new row, §M+2).

### AC-2: Edit a service
**Given** an existing `SERVICES` row
**When** a `reception_admin` updates its `name`, `category`, `default_duration_min`, or `price_gel`
**Then** the row is updated;
**And** an `AUDIT_LOG` `service.updated` event is written with before/after state (§M+2);
**And** existing `BOOKINGS` already created against this service are **not** retroactively re-priced (the booked `service` line item is priced at render time from the booking, see D-2).

### AC-3: Deactivate a service (delete = deactivate)
**Given** an existing active `SERVICES` row
**When** a `reception_admin` deletes it
**Then** the row is **deactivated** (`active = false`), never hard-deleted (D-1);
**And** an `AUDIT_LOG` `service.deactivated` event is written (active → inactive, §M+2);
**And** the service no longer appears in the bookable list but remains referenceable by historical `BOOKINGS`.

### AC-4: Deactivated services are not bookable
**Given** a `SERVICES` row with `active = false`
**When** a mother or `reception_admin` opens the booking form
**Then** the inactive service is excluded from the selectable list;
**And** any attempt to create a `BOOKINGS` row against an inactive service is rejected.

### AC-5: Reactivate a service
**Given** a `SERVICES` row with `active = false`
**When** a `reception_admin` reactivates it
**Then** `active` is set back to `true` (inactive → active);
**And** an `AUDIT_LOG` `service.reactivated` event is written (§M+2);
**And** the service reappears in the bookable list.

## Edge Cases & Negative Scenarios

### EDGE-1: Invalid category
A submitted `category` outside `{hair, nail, facial, wellness}` is rejected with a validation
error; no `SERVICES` row is written (§M enum).

### EDGE-2: Non-positive or malformed price
A `price_gel` that is zero, negative, or non-numeric is rejected. Currency is GEL and travels with
the column (§M+1); no implicit currency conversion.

### EDGE-3: Deactivating a service that has bookings
Deactivating a service referenced by existing `BOOKINGS` succeeds as a soft-deactivate only — the
historical bookings keep their `service_id` and remain valid; the service is never hard-deleted
(D-1).

### EDGE-4: Editing a service with active future bookings
Editing the price/duration of a service that has future `booked` `BOOKINGS` updates the catalog
only; in-flight bookings keep the price captured at render time (D-2). Surfaced to the operator as
an informational note, not blocked.

## Out of Scope

- **OOS-1: Café / retail catalog (`CATALOG_ITEMS`)** — owned by billing; only treatments live in
  scheduling (per `service_mapping.md` Decisions log).
- **OOS-2: Provider/room management** — owned by `us_providers_rooms`.
- **OOS-3: Pricing rules / discounts / packages** — v1 is flat pay-per-use, no memberships (§M+1).
- **OOS-4: The `service` line-item creation on render** — owned by billing (cross-service; this
  story only sets the catalog price).

## Flat Screens

| Screen | Purpose |
|---|---|
| Service catalog list | All services with category, duration hint, price, active status; filter active/inactive |
| Create service form | Name + category + default-duration hint + VAT-inclusive price |
| Edit service form | Update an existing service's fields |
| Deactivate confirmation | Confirm soft-deactivation (warns it is not a hard delete) |

## Decisions log

### D-1: Delete = deactivate, never hard-delete
**Chosen: Soft-deactivate (`active = false`)**

Rationale (per locked decision): a service may be referenced by historical `BOOKINGS`; hard-deleting
would orphan those rows and break audit/billing history. DELETE sets `active = false`.

Considered and rejected:
- Hard delete — orphans `BOOKINGS.service_id` and destroys history.

### D-2: Price captured at render, not retroactive
**Chosen: Catalog edits do not re-price existing bookings**

Rationale (per locked decision): the catalog price is a current default; the `service` line item is
priced at render time (billing), so editing the catalog does not retroactively change already-placed
bookings.

Considered and rejected:
- Retroactive re-pricing — would silently change a mother's quoted price after booking.

## Open Questions for Product

- **Q-1: VAT rate is captured as part of the inclusive price.** Prices are VAT-inclusive at 18%
  (§M+1); if the rate changes, catalog prices must be re-entered. Confirm whether a stored VAT rate
  is needed for future-proofing.
