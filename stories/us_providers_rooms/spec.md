---
story_id: us_providers_rooms
title: Manage providers & rooms
status: needs-design
phase: "§5 — Booking"
side: staff
service: scheduling
entities_touched: [PROVIDERS, ROOMS, BOOKINGS, AUDIT_LOG]
state_machines_touched: ["PROVIDERS.active (active → inactive)", "ROOMS.active (active → inactive)"]
complexity: small
created_at: 2026-06-26
epic: epic_service_booking
derived_from: [C3]
---

# Manage providers & rooms

## User Story
As a **reception_admin** (operator), I want to maintain the bookable **providers** (treatment staff)
and **rooms** (spaces), so that the booking flow has accurate resources to compute availability and
the no-double-book rule against (§5, §M+3.1).

## Context & Business Value
Providers and rooms are the two resources every booking is checked against: no two `BOOKINGS` may
overlap on the same **provider** or the same **room** for overlapping windows (§5, §M+3.1). Keeping
this resource list accurate is a prerequisite for correct availability math in `us_book_appointment`
and `us_walk_in_booking`. Service providers have **no logins in v1** — they are just bookable
resources reception manages on their behalf (§3). This realizes **C3 — Service catalog & resources**.

## Acceptance Criteria

### AC-1: Create a provider
**Given** a `reception_admin` is authenticated
**When** they submit a provider with `name` and `category`
**Then** a `PROVIDERS` row is created with `active = true`;
**And** an `AUDIT_LOG` `provider.created` event is written (§M+2).

### AC-2: Create a room
**Given** a `reception_admin` is authenticated
**When** they submit a room with `name`
**Then** a `ROOMS` row is created with `active = true`;
**And** an `AUDIT_LOG` `room.created` event is written (§M+2).

### AC-3: Edit a provider or room
**Given** an existing `PROVIDERS` or `ROOMS` row
**When** a `reception_admin` updates its fields (provider `name`/`category`, room `name`)
**Then** the row is updated;
**And** an `AUDIT_LOG` `provider.updated` / `room.updated` event is written with before/after (§M+2).

### AC-4: Deactivate a provider or room (delete = deactivate)
**Given** an existing active `PROVIDERS` or `ROOMS` row
**When** a `reception_admin` deletes it
**Then** the resource is **deactivated** (`active = false`), never hard-deleted when referenced by `BOOKINGS` (D-1);
**And** an `AUDIT_LOG` `provider.deactivated` / `room.deactivated` event is written (active → inactive, §M+2);
**And** the resource is excluded from availability computation and from new bookings.

### AC-5: Deactivated resources are not bookable but keep history
**Given** a `PROVIDERS` or `ROOMS` row with `active = false`
**When** the booking form is opened or availability is computed
**Then** the inactive resource is not offered and accepts no new `BOOKINGS`;
**And** existing `BOOKINGS` referencing it remain valid and readable.

### AC-6: Reactivate a provider or room
**Given** a `PROVIDERS` or `ROOMS` row with `active = false`
**When** a `reception_admin` reactivates it
**Then** `active` is set to `true` (inactive → active);
**And** an `AUDIT_LOG` `provider.reactivated` / `room.reactivated` event is written (§M+2);
**And** the resource is again available for booking.

## Edge Cases & Negative Scenarios

### EDGE-1: Deactivating a resource with future bookings
Deactivating a provider or room that has future `booked` `BOOKINGS` is allowed as a soft-deactivate;
the future bookings keep their reference and are surfaced to the operator (so they can reschedule),
but the deactivation does not cascade-cancel them. Hard delete is never performed (D-1).

### EDGE-2: Invalid provider category
A provider `category` that is not a recognised treatment category is rejected with a validation
error; no `PROVIDERS` row is written.

### EDGE-3: Duplicate resource name
Two providers or two rooms may share display names but are distinct rows by `id`; the system
identifies resources by `id`, not name, so duplicate names do not collide in availability math.

### EDGE-4: Empty / missing required name
A blank `name` is rejected for both providers and rooms; no row is written.

## Out of Scope

- **OOS-1: Provider working hours / shift calendars** — v1 computes availability purely from
  overlapping `BOOKINGS` (§M+3.1); shift schedules are a future enhancement.
- **OOS-2: Mapping which provider can deliver which service category** — v1 leaves provider↔service
  matching to the operator's judgment at booking time (see Q-1).
- **OOS-3: Nanunas as a resource** — Nanunas are childcare caregivers (childcare service), not
  treatment providers; managed elsewhere.
- **OOS-4: The availability/conflict computation itself** — owned by the booking stories
  (`us_book_appointment`, `us_walk_in_booking`); this story only manages the resource rows.

## Flat Screens

| Screen | Purpose |
|---|---|
| Providers list | All providers with category and active status; filter active/inactive |
| Create / edit provider | Name + category entry |
| Rooms list | All rooms with active status; filter active/inactive |
| Create / edit room | Room name entry |
| Deactivate confirmation | Confirm soft-deactivation (warns of any future bookings on the resource) |

## Decisions log

### D-1: Delete = deactivate when referenced
**Chosen: Soft-deactivate (`active = false`)**

Rationale (per locked decision): providers and rooms are the resources `BOOKINGS` reference; a
hard-delete would orphan historical and future bookings. DELETE sets `active = false`; the row is
retained.

Considered and rejected:
- Hard delete — orphans `BOOKINGS.provider_id` / `BOOKINGS.room_id` and breaks availability history.

## Open Questions for Product

- **Q-1: Provider↔service category enforcement.** Should the booking form restrict providers to
  matching service categories (a hair provider only for hair services), or leave it to operator
  judgment? Deferred to tech; v1 currently leaves it open (OOS-2).
