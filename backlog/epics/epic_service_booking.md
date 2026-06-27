---
epic_id: epic_service_booking
title: Service Booking
status: ready-for-ba
derived_from: [C3, C4]
service: scheduling
source: from_prd.md
created: 2026-06-26
---

# Epic: Service Booking

## Theme

The treatment catalog, bookable resources (providers + rooms), and the booking lifecycle —
appointments and walk-ins — under availability with the **no-double-book** guarantee (§5,
§M+3.1). Service durations are variable (set per booking). A rendered service becomes a `service`
line item on the visit (owned by [epic_visit_billing](epic_visit_billing.md)).

## Proposed stories

### us_service_catalog — Manage the service catalog
`reception_admin` maintains treatments (category, default-duration hint, price, active flag).
- **Phase:** §5 Booking · **Role:** reception_admin · **Entities:** `SERVICES` · **Service:** scheduling · **Confidence:** High

### us_providers_rooms — Manage providers & rooms
`reception_admin` maintains bookable providers and rooms (the resources availability is computed against).
- **Phase:** §5 Booking · **Role:** reception_admin · **Entities:** `PROVIDERS`, `ROOMS` · **Service:** scheduling · **Confidence:** Medium

### us_book_appointment — Mother books an appointment
Mother self-books a service for a future window; system enforces no overlapping booking on the same provider or room (§M+3.1).
- **Phase:** §5 Booking · **Role:** mother · **Entities:** `BOOKINGS` · **Service:** scheduling · **Confidence:** High

### us_walk_in_booking — Reception creates a walk-in
`reception_admin` slots an on-arrival service request into available provider/room capacity.
- **Phase:** §5 Booking · **Role:** reception_admin · **Entities:** `BOOKINGS` · **Service:** scheduling · **Confidence:** Medium

### us_cancel_reschedule — Cancel / reschedule / no-show
Cancel or reschedule a booking; free cancellation before the cutoff window, else a fee; no-show handling. (Window + fee values are OPEN.)
- **Phase:** §5 Booking · **Role:** mother / reception_admin · **Entities:** `BOOKINGS` · **Service:** scheduling (→ billing for fee) · **Confidence:** Medium

## Logic of combination

`us_service_catalog` + `us_providers_rooms` realize **C3 — Service catalog & resources**;
`us_book_appointment`, `us_walk_in_booking`, `us_cancel_reschedule` realize **C4 — Booking**.
Grouped because availability math, the catalog, and the booking state machine are one bounded
context (scheduling). The no-double-book golden race (§M+3.1) is the shared invariant across the
booking stories.
