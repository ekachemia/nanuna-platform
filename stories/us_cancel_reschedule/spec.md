---
story_id: us_cancel_reschedule
title: Cancel / reschedule / no-show
status: needs-design
phase: "§5 — Booking"
side: customer / staff
service: scheduling
entities_touched: [BOOKINGS, AUDIT_LOG]
state_machines_touched: ["BOOKINGS.status (booked → cancelled | no_show | rescheduled-in-place)"]
complexity: medium
created_at: 2026-06-26
epic: epic_service_booking
derived_from: [C4]
---

# Cancel / reschedule / no-show

## User Story
As a **mother** (self-service) or **reception_admin** (operator), I want to cancel, reschedule, or
mark a no-show on a booking, so that the calendar stays accurate — with a free cancellation window
and a flat fee for late cancellations and no-shows (§5).

## Context & Business Value
This closes the booking lifecycle for **C4 — Booking**. The lifecycle exits are `cancelled` and
`no_show` (§5). A **free cancellation up to 24h before** the appointment, **later cancellation or a
no-show incurs a flat fee** charged to the wallet (§5). The fee becomes its own line item on a visit
— owned by billing/payments (cross-service, §M+1) — so scheduling records the fee on the booking and
signals billing; it does not move money here. Reschedule re-runs the no-double-book check (§M+3.1).

## Acceptance Criteria

### AC-1: Free cancellation before the 24h cutoff
**Given** a `booked` `BOOKINGS` row whose `start_at` is more than 24h away
**When** the mother or `reception_admin` cancels it
**Then** `status` becomes `cancelled` (booked → cancelled);
**And** `cancellation_fee_gel` stays null (no fee, D-1);
**And** an `AUDIT_LOG` `booking.cancelled` event is written (§M+2);
**And** the provider/room window is freed for other bookings (the cancelled booking no longer blocks §M+3.1).

### AC-2: Late cancellation incurs a flat fee
**Given** a `booked` `BOOKINGS` row whose `start_at` is within 24h
**When** it is cancelled
**Then** `status` becomes `cancelled`;
**And** `cancellation_fee_gel` is set to the configured flat fee (amount is OPEN, Q-1, D-2);
**And** the fee is signalled to billing to become its own LINE_ITEM on a visit (cross-service, §M+1 — not implemented here);
**And** an `AUDIT_LOG` `booking.cancelled` event records the fee (§M+2).

### AC-3: No-show incurs a flat fee
**Given** a `booked` `BOOKINGS` row whose `start_at` has passed without the mother arriving
**When** `reception_admin` marks it `no_show`
**Then** `status` becomes `no_show` (booked → no_show);
**And** `cancellation_fee_gel` is set to the configured flat fee (Q-1);
**And** the fee is signalled to billing as a LINE_ITEM (cross-service, §M+1);
**And** an `AUDIT_LOG` `booking.no_show` event records the fee (§M+2).

### AC-4: Reschedule to another available slot
**Given** a `booked` `BOOKINGS` row
**When** the mother or `reception_admin` moves it to a new `[start_at, end_at)` (and optionally a new provider/room)
**Then** the new window is checked against the no-double-book rule (§M+3.1) at the DB level;
**And** on success the booking's window is updated, the booking stays `booked`, and the old window is freed;
**And** an `AUDIT_LOG` `booking.rescheduled` event with before/after windows is written (§M+2).

### AC-5: Reschedule respects horizon and lead time
**Given** a reschedule to a future window
**When** the new `start_at` is less than 1h ahead or more than 30 days out
**Then** the reschedule is rejected with the same horizon/lead message as `us_book_appointment` (D-3).

### AC-6: Only the owning mother or an operator may act
**Given** a booking belonging to mother M
**When** a cancel/reschedule is requested
**Then** the requester must be M (session-derived `mother_id`, §3) or an authorized operator (`reception_admin`); otherwise it is refused;
**And** a mother may act only on her own `BOOKINGS`.

## Edge Cases & Negative Scenarios

### EDGE-1: Reschedule collides with another booking (§M+3.1)
The new window overlaps an existing booking on the target provider/room. The DB exclusion constraint
rejects the move; the original booking is left unchanged (atomic — no half-moved state).

### EDGE-2: Cancel exactly at the 24h boundary
A cancellation at exactly 24h before `start_at` is treated as **free** (the cutoff is inclusive of
the 24h-or-more side, D-1); cancelling at 23h59m incurs the fee. Pins the boundary.

### EDGE-3: Double cancellation (idempotency)
Cancelling an already-`cancelled` booking is a no-op — no second fee, no duplicate `AUDIT_LOG`
state change; the system reports it is already cancelled.

### EDGE-4: Cancel/reschedule an in-progress or done booking
A booking already `in_progress` or `done` cannot be cancelled or rescheduled through this flow;
those are terminal/active states handled at the visit, not the calendar.

### EDGE-5: No-show on a booking the mother actually attended
A `no_show` mark is reversible by an operator before settlement (correction), removing the fee and
writing an `AUDIT_LOG` correction; after settlement it is a billing refund concern (cross-service).

## Out of Scope

- **OOS-1: Charging the cancellation/no-show fee to the wallet** — owned by payments; settlement
  charges the visit total (§10, §M+3.4). This story records the fee and signals billing.
- **OOS-2: Creating the fee LINE_ITEM** — owned by billing (the visit spine, §M+1).
- **OOS-3: Refunding a fee after settlement** — owned by billing/payments refund flow (§10).
- **OOS-4: The flat-fee amount value** — configurable and OPEN (Q-1); not hardcoded here.

## Flat Screens

| Screen | Purpose |
|---|---|
| Booking detail | Shows a booking with cancel / reschedule / mark-no-show actions (per role) |
| Cancel confirmation | States whether the cancellation is free or incurs the flat fee (with the 24h rule) |
| Reschedule slot picker | Choose a new window/provider/room; re-checks availability (§M+3.1) |
| No-show confirmation (reception) | Confirm marking a passed booking as no-show + fee |
| Fee-applied notice | Informs that a late-cancel / no-show flat fee will be charged at settlement |

## Decisions log

### D-1: Free cancellation window = 24h (inclusive)
**Chosen: Free up to 24h before; later = flat fee**

Rationale (per locked decision + §5): balances mother flexibility against lost provider/room slots.
At exactly 24h it is free; inside 24h a flat fee applies.

Considered and rejected:
- No free window — penalizes all changes.
- 48h window — too restrictive for mothers' variable schedules.

### D-2: Late-cancel and no-show fee = flat, configurable
**Chosen: A single configurable flat fee (amount OPEN)**

Rationale (per locked decision + §5, §M+1): a flat fee is simple and predictable; the exact amount is
a configurable value the business sets (Q-1), not a percentage of the service.

Considered and rejected:
- Percentage-of-service fee — more complex; not requested for v1.

### D-3: Reschedule re-applies booking constraints
**Chosen: Reschedule re-runs §M+3.1 + horizon/lead checks**

Rationale (per locked decision): a reschedule is effectively a re-booking of the window, so it must
honor the same no-double-book and horizon/lead-time rules as `us_book_appointment`.

## Open Questions for Product

- **Q-1: Flat-fee amount.** The cancellation/no-show flat fee is configurable and **OPEN** (§5,
  §M+1); the concrete value must be set by the business before launch.
- **Q-2: Fee charge timing.** Whether the fee is charged immediately or accrued onto the mother's
  next/open visit at settlement is a billing/payments decision (cross-service, §10).
