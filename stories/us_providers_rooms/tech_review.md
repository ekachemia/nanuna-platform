---
story_id: us_providers_rooms
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: false
---

# Independent design review — Manage providers & rooms

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (create provider) | yes — Proposed Approach; `CreateProviderRequest` | yes — Happy path "Create a provider" | ok |
| AC-2 (create room, no category) | yes — `CreateRoomRequest` (name only); UX-D4 | yes — Happy path "Create a room … no category field" | ok |
| AC-3 (edit) | yes — PATCH provider/room | yes — Happy path "Edit a provider's name/category and a room's name" | ok |
| AC-4 (deactivate = soft) | yes — DELETE → active=false; D-1 | yes — Happy path "Deactivate" + Failure "DELETE never hard-deletes" | ok |
| AC-5 (inactive not bookable, keeps history) | partial here (flag owned) — booking-time exclusion in booking stories (RISK-1) | partial — soft-deactivate test here; booking-time exclusion tested in us_book_appointment/us_walk_in_booking | ok (see F-1) |
| AC-6 (reactivate) | yes — POST :id/activate | yes — Happy path "Reactivate" | ok |
| EDGE-1 (deactivate w/ future bookings, no cascade) | yes — D-4, surface count, no cascade-cancel | yes — Boundary "deactivating … w/ future booked … not cascade-cancelled; operator shown the count" | ok |
| EDGE-2 (invalid provider category) | yes — Zod + DB enum | yes — Boundary "invalid provider category" | ok |
| EDGE-3 (duplicate name allowed) | yes — D-3, no unique constraint on name | yes — Boundary "two providers/rooms same name … distinct id rows" (explicit assertion) | ok |
| EDGE-4 (blank name) | yes — Zod min(1) | yes — Boundary "blank/missing name" | ok |

## Findings

### F-1 (advisory · traceability) — AC-5 booking-time exclusion enforced downstream
As with the service catalog, the "inactive resource accepts no new BOOKINGS / excluded from
availability" half of AC-5 is enforced in the booking stories (their EDGE-2/EDGE-3), not here. This is
the correct boundary — this story owns the `active` flag, not the BOOKINGS insert — and is disclosed as
RISK-1. Confirmed that us_book_appointment EDGE-2 and us_walk_in_booking EDGE-3 carry the active-resource
rejection against deactivated sibling rows. No coverage hole. Advisory only.
**Suggested fix:** none required. **Ref:** AC-5 / RISK-1

### F-2 (advisory · schema) — EDGE-1 "surface future bookings" relies on a query not specified here
EDGE-1 / D-4 require that deactivation surfaces the count of future `booked` bookings to the operator
so they can reschedule. The design states this behavior and the UX shows the count, but the read query
(count `BOOKINGS WHERE provider_id/room_id = :id AND status='booked' AND start_at > now()`) is not
written into the contract or charter as an endpoint/field. The build engine should not have to invent
the shape.
**Suggested fix:** add the "future-bookings count" read to the contract (e.g. returned on the
deactivate pre-check or a small GET) so the EDGE-1 operator warning has a defined data source. **Ref:**
EDGE-1 / D-4

## Verdict
**pass** — Contract is sound and fully covered. Sensitivity `false` is correct: providers/rooms are
non-PII reference data (providers have no logins in v1, §3), no money, no credentials, no authz change —
only reception_admin mutation behind RolesGuard + RLS. The two structural decisions that matter are
right: no unique constraint on `name` (EDGE-3, so the §M+3.1 availability math keys on `id`, never
colliding legitimate duplicates) and no cascade-cancel on deactivate (EDGE-1, avoiding silent
appointment loss). Soft-delete preserves booking history. Advancing to dev.
