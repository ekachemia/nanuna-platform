---
story_id: us_walk_in_booking
title: Reception creates a walk-in
status: needs-design
phase: "§5 — Booking"
side: staff
service: scheduling
entities_touched: [BOOKINGS, SERVICES, PROVIDERS, ROOMS, AUDIT_LOG]
state_machines_touched: ["BOOKINGS.status (→ in_progress)"]
complexity: small
created_at: 2026-06-26
epic: epic_service_booking
derived_from: [C4]
---

# Reception creates a walk-in

## User Story
As a **reception_admin** (operator), I want to create an on-arrival walk-in booking and slot it into
an available provider and room, so that a mother who arrives without an appointment can be served
immediately — without colliding with any existing booking (§5, §M+3.1).

## Acceptance Criteria

### AC-1: Create a walk-in already in progress
**Given** an authenticated `reception_admin` and an active `SERVICES`, available `PROVIDERS`, and available `ROOMS`
**When** they create a walk-in for a mother with a chosen window starting now
**Then** a `BOOKINGS` row is created with `type = walk_in`, `status = in_progress` (created at/near in_progress, D-1), the mother's `mother_id`, `service_id`, `provider_id`, `room_id`, and `start_at`/`end_at`;
**And** an `AUDIT_LOG` `booking.created` event is written (actor = the operator, §M+2).

### AC-2: No double-book on provider or room (golden race §M+3.1)
**Given** an existing `booked` or `in_progress` `BOOKINGS` on provider P or room R for window W
**When** reception attempts to slot a walk-in onto provider P **or** room R for any overlapping window
**Then** the walk-in is **rejected** with a "resource busy" message;
**And** no overlapping `BOOKINGS` row is created — enforced at the **DB level** (the same exclusion constraint as `us_book_appointment`, §M+3.1).

### AC-3: Variable duration set at creation
**Given** the selected service's `default_duration_min` is a hint (§5)
**When** reception sets the walk-in length
**Then** `[start_at, end_at)` reflects the chosen duration; the catalog default only pre-fills.

### AC-4: Walk-in skips the lead-time / horizon constraints
**Given** a walk-in is an on-arrival booking
**When** reception creates it starting now
**Then** the 1h-lead and 30-day-horizon limits of `us_book_appointment` do **not** apply (a walk-in starts immediately, D-2);
**And** only the no-double-book rule (§M+3.1) and resource-active checks apply.

### AC-5: Childcare optional
**Given** a walk-in for a mother
**When** reception creates it with no child in care
**Then** the walk-in succeeds with no childcare association (§5).

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent walk-in vs appointment on the same resource (§M+3.1)
A walk-in and an appointment race for the same provider/room window. The DB exclusion constraint
guarantees exactly one commits, regardless of `type`; the loser is rejected. Walk-ins and
appointments share one constraint space.

### EDGE-2: No free provider or room
When every provider or every room is busy for the requested window, the walk-in cannot be created;
reception sees which resources are occupied so they can pick another window or resource.

### EDGE-3: Walk-in against an inactive resource
Slotting onto a deactivated (`active = false`) service, provider, or room is rejected.

### EDGE-4: Walk-in created at booked instead of in_progress
If reception pre-creates a walk-in slightly before service starts, it may be `booked` and then moved
to `in_progress`; the lifecycle `booked → in_progress → done` still holds (§5). The default is to
create directly at `in_progress` (D-1).

## Out of Scope

- **OOS-1: Self-service mother appointment booking** — owned by `us_book_appointment`.
- **OOS-2: Cancel / reschedule / no-show** — owned by `us_cancel_reschedule`.
- **OOS-3: Visit open / attaching the walk-in to a `VISITS` row** — owned by billing (§6); a walk-in
  binds to the open visit at arrival (`visit_id`), but the visit lifecycle is cross-service.
- **OOS-4: The `service` line item on render** — owned by billing on `booking.done` (Flow 3).

## Flat Screens

| Screen | Purpose |
|---|---|
| Walk-in create form | Pick mother, service, provider, room, and an immediate window |
| Resource availability view | Shows which providers/rooms are free right now |
| Walk-in confirmed | The created in-progress walk-in details |
| Resource-busy notice | "That provider/room is busy" when the §M+3.1 check rejects |

## Decisions log

### D-1: Walk-in created at in_progress
**Chosen: Default `status = in_progress` on creation**

Rationale (per locked decision + §5): a walk-in is an on-arrival service that typically starts
immediately, so it is created already at (or near) `in_progress` rather than `booked`.

Considered and rejected:
- Always create at `booked` then transition — extra step for the common on-arrival case.

### D-2: Walk-in exempt from lead-time/horizon
**Chosen: No 1h-lead / 30-day-horizon for walk-ins**

Rationale (per locked decision): those limits exist for future appointments; a walk-in starts now by
definition. The no-double-book rule (§M+3.1) and resource-active checks still apply.

## Open Questions for Product

- **Q-1: Auto-suggest the next free provider/room.** Should the walk-in form auto-pick the first
  available resource, or always require manual selection? Deferred to tech/UX.
