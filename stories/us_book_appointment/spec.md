---
story_id: us_book_appointment
title: Mother books an appointment
status: needs-design
phase: "§5 — Booking"
side: customer
service: scheduling
entities_touched: [BOOKINGS, SERVICES, PROVIDERS, ROOMS, AUDIT_LOG]
state_machines_touched: ["BOOKINGS.status (→ booked)"]
complexity: medium
created_at: 2026-06-26
epic: epic_service_booking
derived_from: [C4]
---

# Mother books an appointment

## User Story
As a **mother** (customer, self-service), I want to book a treatment for a future time against an
available provider and room, so that I have a guaranteed slot when I arrive — without ever
colliding with someone else's booking on the same provider or room (§5, §M+3.1).

## Context & Business Value
Self-service appointment booking is the core of **C4 — Booking**. It must honor the system's
hardest scheduling invariant: **no double-booking** of a provider or room (golden race §M+3.1).
Durations are **variable** — the mother picks the window; the catalog `default_duration_min` only
seeds the form (§5). Childcare is **optional**: a mother may book a treatment with no child in care
(§5). A booking that is later rendered (`done`) becomes a `service` line item on her visit, owned by
billing (cross-service, §M+1, `service_mapping.md` Flow 3) — out of scope to implement here.

## Acceptance Criteria

### AC-1: Successful appointment booking
**Given** an authenticated mother and an active `SERVICES`, an active `PROVIDERS`, and an active `ROOMS`
**When** she books a window `[start_at, end_at)` that is at least 1h ahead and within 30 days, with no overlapping booking on that provider or room
**Then** a `BOOKINGS` row is created with `mother_id` (from session, §3), `service_id`, `provider_id`, `room_id`, `type = appointment`, the chosen `start_at`/`end_at`, and `status = booked`;
**And** `visit_id` is left null (set at arrival, §6);
**And** an `AUDIT_LOG` `booking.created` event is written (§M+2);
**And** the mother sees a booking-confirmed screen.

### AC-2: No double-book on provider or room (golden race §M+3.1)
**Given** an existing `booked` or `in_progress` `BOOKINGS` row on provider P or room R for window W
**When** a mother attempts to book the same provider P **or** the same room R for any window overlapping W
**Then** the booking is **rejected** with a "slot no longer available" message;
**And** **no** overlapping `BOOKINGS` row is created — enforced at the **DB level** (exclusion/constraint), not app-logic alone (§M+3.1).
*(Cancelled and no_show bookings do not block — they are terminal exits, §5.)*

### AC-3: Variable duration set at booking
**Given** a selected service whose `default_duration_min` is a hint (§5)
**When** the mother adjusts the appointment length
**Then** the booked window `[start_at, end_at)` reflects her chosen duration, not the catalog default;
**And** the catalog default only pre-fills the form.

### AC-4: Booking horizon and lead time enforced
**Given** a booking attempt
**When** `start_at` is less than 1h from now, or more than 30 days ahead
**Then** the booking is rejected with a clear message stating the allowed window (min 1h lead, max 30 days, D-1).

### AC-5: Childcare is optional
**Given** a mother booking a treatment
**When** she books with no child specified for care
**Then** the booking succeeds with no childcare association (§5 — a mother may book with no child in care);
**And** booking is never gated on having a child profile.

### AC-6: Mother scoping
**Given** an authenticated mother
**When** she creates or views her bookings
**Then** the `mother_id` is derived from the session, never client input (§3);
**And** she can read only her own `BOOKINGS`.

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent identical bookings (the §M+3.1 race)
Two requests try to book the same provider/room for overlapping windows at the same instant. The
DB exclusion constraint guarantees **exactly one** succeeds; the loser receives the AC-2 rejection.
No app-level "check-then-insert" gap may let both through.

### EDGE-2: Booking against an inactive resource
Booking a service, provider, or room whose `active = false` (deactivated in `us_service_catalog` /
`us_providers_rooms`) is rejected even if a stale form referenced it.

### EDGE-3: end_at not after start_at
A window where `end_at <= start_at` (zero or negative duration) is rejected with a validation error.

### EDGE-4: Booking exactly at a boundary
A new booking whose `start_at` equals another booking's `end_at` on the same provider/room (adjacent,
non-overlapping) is **allowed** — half-open intervals `[start, end)` do not overlap at the touch
point. This pins the overlap semantics for the constraint.

### EDGE-5: Provider and room from different categories
Booking succeeds regardless of provider↔service category matching in v1 (left open, see
`us_providers_rooms` Q-1); the conflict rule is purely time/resource based.

## Out of Scope

- **OOS-1: Walk-in bookings** — owned by `us_walk_in_booking` (`type = walk_in`).
- **OOS-2: Cancel / reschedule / no-show** — owned by `us_cancel_reschedule`.
- **OOS-3: The `service` line item on render** — owned by billing; created on `booking.done`
  (cross-service, Flow 3). This story only creates the `booked` appointment.
- **OOS-4: Booking confirmation / reminder emails** — owned by notifications (§M+4); this story may
  emit the event but does not render/deliver the email.

## Flat Screens

| Screen | Purpose |
|---|---|
| Service browse / select | Pick an active treatment (category, duration hint, price) |
| Slot picker | Choose date/time within the 30-day horizon and a provider/room; shows availability |
| Duration adjust | Set the variable appointment length (pre-filled from the catalog hint) |
| Booking review & confirm | Summary of service, provider, room, window, VAT-inclusive price |
| Booking confirmed | Success screen with the booked appointment details |
| Slot-unavailable notice | "That slot is no longer available" when the §M+3.1 check rejects |

## Decisions log

### D-1: Booking horizon = 30 days, lead time = 1h
**Chosen: Up to 30 days ahead, minimum 1h lead**

Rationale (per locked decision): bounds the bookable window so availability stays manageable and
mothers cannot book in the immediate past or absurdly far out.

Considered and rejected:
- No horizon / no lead time — unbounded calendar, harder to staff and reason about.

### D-2: No-double-book enforced at the DB level
**Chosen: DB exclusion/constraint, not app-only**

Rationale (per locked decision + §M+3.1): a check-then-insert in app code has a race window; the
overlap guarantee must be a database-level exclusion constraint over (provider, window) and (room,
window) so concurrent requests cannot both commit.

Considered and rejected:
- App-level availability check before insert — has a TOCTOU gap under concurrency.

### D-3: Childcare optional
**Chosen: Booking never requires a child in care**

Rationale (per locked decision + §5): the visit model works with or without a child; treatment
booking is independent of childcare.

## Open Questions for Product

- **Q-1: Booking confirmation / reminder email content & timing.** Delivery is owned by
  notifications and depends on the v1 email provider (§M+4), chosen in `/sdlc-stack`.
- **Q-2: Provider↔service category matching.** Whether the slot picker should restrict providers to
  the service category is still open (see `us_providers_rooms` Q-1).
