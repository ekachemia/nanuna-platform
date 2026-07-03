---
story_id: us_walk_in_booking
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Reception creates a walk-in [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 walk-in born in_progress + audit + event | spec.md | test/scheduling/walk-in-booking.test.ts:ac1_operator_creates_walk_in_in_progress | integration | ✓ passing |
| AC-2 no double-book (provider/room, DB-level) | spec.md | walk-in-booking.test.ts:ac2_conflict_with_existing_appointment | integration | ✓ passing |
| AC-2 terminal (cancelled/no_show) doesn't block | spec.md | walk-in-booking.test.ts:ac2_terminal_does_not_block | integration | ✓ passing |
| AC-3 variable duration set at creation | spec.md | walk-in-booking.test.ts:ac3_variable_duration_at_creation | integration | ✓ passing |
| AC-4 walk-in skips lead/horizon | spec.md | walk-in-booking.test.ts:ac4_no_horizon_or_lead | integration | ✓ passing |
| AC-4 startAt defaults to now() | spec.md/D-2 | walk-in-booking.test.ts:ac4_startat_defaults_to_now_when_omitted | integration | ✓ passing |
| AC-5 childcare optional | spec.md | walk-in-booking.test.ts:ac5_childcare_optional | integration | ✓ passing |
| EDGE-1 cross-type walk-in vs appointment race (provider) | spec.md/tech charter | walk-in-booking-race.test.ts:edge1_cross_type_provider_race | concurrency (real parallel txns) | ✓ passing |
| EDGE-1 loser leaves no trace (cross-type) | tech charter | walk-in-booking-race.test.ts:loser_leaves_no_trace | concurrency | ✓ passing |
| §M+3.1 walk-in vs walk-in room race | tech charter | walk-in-booking-race.test.ts:walkin_vs_walkin_room_race | concurrency | ✓ passing |
| EDGE-2 no free resource ⇒ reject | spec.md | walk-in-booking.test.ts:ac2_conflict_with_existing_appointment (BE reject proven) | integration | ✓ passing (BE) — availability *view* is FE/advisory |
| EDGE-3 inactive service | spec.md | walk-in-booking.test.ts:edge3_inactive_service | integration | ✓ passing |
| EDGE-3 inactive provider | spec.md | walk-in-booking.test.ts:edge3_inactive_provider | integration | ✓ passing |
| EDGE-3 inactive room | spec.md | walk-in-booking.test.ts:edge3_inactive_room | integration | ✓ passing |
| EDGE-3 window end<=start | spec.md | walk-in-booking.test.ts:edge3_window | integration | ✓ passing |
| EDGE-4 lifecycle booked→in_progress holds | spec.md | walk-in-booking.test.ts:edge4_lifecycle_supports_booked_then_in_progress | integration | ✓ passing |
| D-3 motherId must be a mother (role) | tech charter | walk-in-booking.test.ts:d3_motherid_must_be_a_mother | integration | ✓ passing |
| D-3 motherId unknown | tech charter | walk-in-booking.test.ts:d3_motherid_unknown | integration | ✓ passing |
| Operator-gated (§3) non-operator ⇒ 403 | tech.md invariants / §3 | walk-in-booking.test.ts:authz_non_operator_rejected | integration | ✓ passing (ADDED by verify) |

## Gap Analysis

- **Filled:** `authz_non_operator_rejected` — the service's defence-in-depth `ForbiddenException`
  (walk-in.service.ts:74-76) for a non-operator principal (a mother reaching the service) had no test.
  The route's `RolesGuard('reception_admin','admin')` covers the HTTP layer, but the service-level
  guard branch was uncovered. Added a service-level test: a `mother` principal ⇒ 403, no row.
- **EDGE-2 (availability view visibility):** the *rejection* on a busy resource is proven at the BE
  (ac2_conflict). The "shows which resources are occupied" surface is a frontend/advisory-view concern
  (`GET /availability`) owned by the FE lane / us_book_appointment's advisory endpoint — not a
  gap in this BE story. No behavior deferred; BE reject path fully covered.

## Code Review

Reviewed the diff (`walk-in.service.ts`, `walk-in.controller.ts`, `dto/walk-in.dto.ts`,
`scheduling.module.ts`) against tech.md (contract) and spec.md (ACs).

| Finding | Severity |
|---|---|
| Contract conformance — DTO matches Typed Contract Slot exactly (motherId/serviceId/providerId/roomId uuid, optional startAt, endAt, refine end>start only when startAt present). Reuses Booking/BookingConflictError from booking.dto (D-4). | none (conforms) |
| Golden-race fidelity — the insert IS the race; 23P01 caught, txn rolls back (no row, no audit), maps to 409 slot_unavailable with conflictOn from constraint name. Matches §M+3.1 / D-4 exactly. EXCLUDE constraints in 0011 are partial on status IN ('booked','in_progress','done'), keyed on provider/room + range, NO type in predicate ⇒ one shared constraint space across types — verified against migration. | none (correct) |
| Authz — RolesGuard('reception_admin','admin') on the controller + defence-in-depth role check in the service; mother_id server-resolved from body, validated role='mother', never from session, never trusted raw (D-3). | none (correct) |
| Audit — booking.created written in the SAME txn as the insert, actor = operator (§M+2), redaction n/a (no secrets on a booking row). | none (correct) |
| Event emitted AFTER commit, publisher never throws (won't roll back a committed walk-in). | advisory (good practice) |
| No 1h-lead / 30-day-horizon check (D-2/AC-4); startAt defaults to server now(). | none (correct per spec) |
| No new migration — reuses bookings 0011; module wires WalkInController/WalkInService. | none (correct) |

**Blocking findings: 0. Advisory: 0 material.**

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass | 0 (walk-in) | Walk-in files: 18/18 pass (incl. cross-type race). Full api suite: 399/400; the 1 failure was test/profiles/reception-manage-child.test.ts (UNRELATED — hook/test timeout under shared-pooler contention). Confirmed environmental: re-ran that file in isolation ⇒ 17/17 pass. Walk-in change touches only new scheduling files. |

## Failure Log

(none — all walk-in tests pass; the single full-suite failure was an environmental timeout in an
unrelated profiles test, confirmed green on isolated retry.)

## Coverage Summary

- ACs covered: 5/5 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered: 4/4 (EDGE-1/2/3/4; EDGE-2 view is FE/advisory, BE reject covered)
- Golden race (§M+3.1): cross-type provider race + walk-in-vs-walk-in room race + loser-no-trace — all passing (real parallel transactions)
- RISKs: RISK-1 (shared-constraint dependency) actively proven by the cross-type race + migration inspection; RISK-2 (server clock) covered by ac4_startat_defaults_to_now
- Tests added by verify: 1 (authz_non_operator_rejected)
</content>
</invoke>
