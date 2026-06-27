---
service: scheduling
title: Scheduling
owned_phases:
  - "§5 — Booking"
status: active
---

# Scheduling

## Summary
Owns the **service catalog** (treatments), the bookable **providers** and **rooms**, and **bookings**
(appointments + walk-ins) with their lifecycle and the **no-double-book** availability rule (§5,
§M+3.1). Service durations are **variable** — set per booking; the catalog `default_duration_min` is
a hint only. It produces a "service rendered" signal that becomes a `service` line item on the visit
(owned by billing). It does **not** own the visit or the money math (→ billing); it owns
*when/who/where*, not *what it costs on the tab* (`service_mapping.md` §3).

## Entities owned (this service is source-of-truth)

- `SERVICES`
- `PROVIDERS`
- `ROOMS`
- `BOOKINGS`

## Entities read from other services

- `USERS` (owned by identity) — a booking belongs to a mother (`mother_id` → `USERS` where `role = mother`); auth/role resolved by identity (§3).

## Workflows supported

<!-- auto-managed: append-only -->
- Manage the service catalog: CRUD on `SERVICES`; delete = deactivate (`active = false`), never hard-delete when referenced by `BOOKINGS`; prices VAT-inclusive (us_service_catalog)
- Manage providers & rooms: CRUD on `PROVIDERS` and `ROOMS`; deactivate not hard-delete when referenced by `BOOKINGS` (us_providers_rooms)
- Mother books an appointment: future-window booking within 30-day horizon / 1h lead, variable duration, optional childcare, no-double-book at the DB level (§M+3.1) (us_book_appointment)
- Reception creates a walk-in: on-arrival `type = walk_in` booking created at `in_progress`, same no-double-book rule (§M+3.1) (us_walk_in_booking)
- Cancel / reschedule / no-show: free cancellation up to 24h, else a configurable flat fee; reschedule re-checks §M+3.1; fee signalled to billing as a LINE_ITEM (us_cancel_reschedule)

### Tech-design notes (appended by tech-architect 2026-06-26)
- **§M+3.1 no-double-book is enforced by two Postgres `EXCLUDE` constraints** (via the `btree_gist` extension) on `BOOKINGS`: `EXCLUDE USING gist (provider_id WITH =, tstzrange(start_at,end_at,'[)') WITH &&)` and the same on `room_id`, each `WHERE (status IN ('booked','in_progress','done'))`. Half-open `[)` ranges ⇒ adjacent bookings (one's `end_at` = another's `start_at`) do **not** overlap; the partial `WHERE` ⇒ `cancelled`/`no_show` rows never block. The constraint — not app logic — is the sole correctness authority; the availability read is advisory only. drizzle-kit cannot emit `EXCLUDE`, so the SQL is hand-written into the generated migration. Mandatory parallel-transaction tests cover the race. (us_book_appointment)
- **Walk-ins share the same `BOOKINGS` table + the same `EXCLUDE` constraint space** as appointments — a walk-in (`type=walk_in`, created `status=in_progress`, D-1) cannot double-book a provider/room held by an appointment and vice-versa. Walk-ins are **exempt from the 1h-lead / 30-day-horizon** (D-2); only no-double-book + active-resource checks apply. `mother_id` is server-resolved from the chosen mother (validated `role=mother`), not the operator session. (us_walk_in_booking)
- **Booking horizon (appointments only):** `start_at ∈ [now()+1h, now()+30d]`, evaluated against server `now()` (D-1). `end_at > start_at` enforced app-side + a DB `CHECK` backstop. Durations are variable (booker sets the window; `default_duration_min` is a hint). `visit_id` is NULL until arrival (§6). (us_book_appointment)
- **Lifecycle:** `booked → in_progress → done`, with `cancelled` / `no_show` terminal exits. Cancel/reschedule require `status='booked'` (in_progress/done are managed at the visit). **Reschedule = a single atomic `UPDATE`** re-validated by the `EXCLUDE` constraints + horizon/lead (D-3); on conflict the original booking is left unchanged (no half-moved state). **Cancel is idempotent** (no second fee). (us_cancel_reschedule)
- **Cancellation/no-show fee:** free iff `(start_at - now()) >= 24h` (inclusive at exactly 24h), server-time; else `cancellation_fee_gel = <config>`. The **fee amount is OPEN/config** (Q-1, §5) — never hardcoded. **No money moves in scheduling** — the fee is recorded on the booking and signalled to billing via `scheduling.booking.cancelled`; billing creates the LINE_ITEM, payments charges at settlement (§10). (us_cancel_reschedule)
- **Authorization spine (§3):** `reception_admin`-only for catalog/resource management (`SERVICES`, `PROVIDERS`, `ROOMS`) via NestJS `RolesGuard` + Supabase RLS write policies. Mothers self-book with `mother_id` from the session (RLS own-row reads); cancel/reschedule allow the owning mother or an operator, no-show + reverse-no-show are operator-only. Catalog/resource deletes = **deactivate** (`active=false`), never hard-delete when referenced by `BOOKINGS`. Duplicate provider/room display names are allowed (rows keyed by `id`; no unique constraint on `name`). (us_service_catalog, us_providers_rooms, us_book_appointment, us_cancel_reschedule)

## Related epics

<!-- auto-managed: append-only -->
- epic_service_booking
- us_service_catalog
- us_providers_rooms
- us_book_appointment
- us_walk_in_booking
- us_cancel_reschedule

## Public API surface

```
# Catalog (reception_admin)
POST   /v1/scheduling/services             # create a service
PATCH  /v1/scheduling/services/:id         # edit a service
DELETE /v1/scheduling/services/:id         # deactivate (soft) — never hard-delete
POST   /v1/scheduling/services/:id/activate

# Resources (reception_admin)
POST   /v1/scheduling/providers            # create a provider
PATCH  /v1/scheduling/providers/:id        # edit a provider
DELETE /v1/scheduling/providers/:id        # deactivate (soft)
POST   /v1/scheduling/rooms                # create a room
PATCH  /v1/scheduling/rooms/:id            # edit a room
DELETE /v1/scheduling/rooms/:id            # deactivate (soft)

# Bookings (mother self-service + reception_admin)
GET    /v1/scheduling/availability         # free provider/room windows
POST   /v1/scheduling/bookings             # create appointment (type=appointment)
POST   /v1/scheduling/bookings/walk-in     # reception walk-in (type=walk_in, in_progress)
PATCH  /v1/scheduling/bookings/:id         # reschedule (re-checks §M+3.1)
POST   /v1/scheduling/bookings/:id/cancel  # cancel (free <24h cutoff, else flat fee)
POST   /v1/scheduling/bookings/:id/no-show # reception marks no-show (flat fee)
```

Brief notes: no-double-book is enforced by a **DB-level exclusion constraint** over (provider,
window) and (room, window) using half-open `[start_at, end_at)` intervals — not app-logic alone
(§M+3.1). Durations are variable (set per booking; catalog default is a hint). Booking lifecycle:
`booked → in_progress → done`, with `cancelled` / `no_show` terminal exits. `mother_id` is always
session-derived (§3). Cancellation/no-show flat-fee **amount is OPEN** (§5). All catalog/resource/
booking state, money, and permission changes write `AUDIT_LOG` (§M+2). Childcare is optional per
booking (§5).

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `scheduling.booking.created` | A booking (appointment or walk-in) is created | `booking_id`, `mother_id`, `service_id`, `provider_id`, `room_id`, `type`, `start_at`, `end_at` |
| `scheduling.booking.done` | A booking is rendered/completed — billing creates a `service` LINE_ITEM | `booking_id`, `mother_id`, `service_id`, `visit_id` |
| `scheduling.booking.cancelled` | A booking is cancelled or marked no-show; carries any flat fee for billing | `booking_id`, `mother_id`, `status`, `cancellation_fee_gel` |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| _(none in v1)_ | | |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: scheduling
