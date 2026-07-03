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

---

## Verify — [fe]

_Layer: fe · Run date: 2026-07-03 · Result: GREEN · loop_counter: 0_

Route: `/console/bookings/new` (WalkInConsole). Diff: `walk-in-console.tsx`, `page.tsx`,
`lib/scheduling/walk-in.ts`, `lib/i18n/messages.ts` (+ka/en), `tests/unit/walk_in_client.test.ts`,
`tests/e2e/walk_in_booking.spec.ts`. Verified against the MERGED backend (PR #75) as contract.

### Merge-conflict handling

`git merge origin/main` — the initial merge against a stale local ref reported "already up to date",
but a fresh `git fetch origin main` revealed main had advanced (PR #89 fixed `landing.test.tsx`; PR #76
landed `us_child_release` be). Re-merged the fresh main: it merged **cleanly** (no conflict) — the
documented additive `messages.ts` union resolved automatically and both walk-in i18n blocks (ka + en,
42 keys each = 84 occurrences) survived intact. Typecheck re-run green after merge.

### Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 create → confirmed in_progress | spec.md | walk_in_client:ac1_maps_201... + e2e:ac1_happy_path_create_to_confirmed_in_progress | unit+e2e | ✓ passing |
| AC-2 409 resource-busy recoverable (provider) | spec.md | walk_in_client:ac2_maps_409_slot_unavailable_provider_conflict + e2e:ac2_resource_busy_409_is_recoverable_and_states_nothing_created | unit+e2e | ✓ passing |
| AC-2 409 resource-busy (room) | spec.md | walk_in_client:ac2_maps_409_slot_unavailable_room_conflict | unit | ✓ passing |
| AC-2 409 unknown conflict attribution | spec.md | walk_in_client:ac2_unknown_conflict_attribution_defaults_gracefully | unit | ✓ passing |
| AC-3 variable duration on the wire | spec.md | walk_in_client:ac3_endAt_reflects_chosen_duration_not_catalog_default (+ac3_different_duration...) + e2e:ac3_chosen_duration_sent... | unit+e2e | ✓ passing |
| AC-4 no lead (start=now accepted) | spec.md | walk_in_client:ac4_a_start_of_now_is_accepted_no_lead_applies + e2e:...ac4_no_lead_horizon... | unit+e2e | ✓ passing |
| AC-4 no horizon (60d-future accepted) | spec.md | walk_in_client:ac4_a_far_future_start_is_accepted_no_horizon_applies | unit | ✓ passing |
| AC-4 startAt omitted defaults to now | spec.md/D-2 | walk_in_client:ac4_omitted_startAt_defaults_to_now_and_is_accepted (+omits startAt from body) | unit | ✓ passing |
| AC-5 childcare never gated | spec.md | e2e:ac5_childcare_never_gated | e2e | ✓ passing |
| EDGE-1 race-loser 409 surfaced (FE) | spec.md | (same as AC-2 409 path — DB race is be-lane; FE surfaces the 409) | unit+e2e | ✓ passing |
| EDGE-2 no free provider blocks create | spec.md | e2e:edge2_no_free_provider_blocks_creation | e2e | ✓ passing |
| EDGE-2 no free room blocks create | spec.md | e2e:edge2_no_free_room_blocks_creation | e2e | ✓ passing (ADDED by verify) |
| EDGE-3 422 inactive resource | spec.md | walk_in_client:edge3_maps_422_inactive_resource | unit | ✓ passing |
| EDGE-3 422 invalid window | spec.md | walk_in_client:edge3_maps_422_invalid_window | unit | ✓ passing |
| EDGE-3 window end<=start rejected client-side | spec.md | walk_in_client:edge3_rejects_end_equal_start, edge3_rejects_end_before_start, edge3_zero_duration_yields_end_equal_start | unit | ✓ passing |
| EDGE-4 booked→in_progress lifecycle | spec.md | (DB/be-lane — enum + status machine owned by scheduling be) | n/a fe | ✓ covered be |
| D-3 motherId shape guard (client) | tech.md | walk_in_client:validateWalkInMotherId (empty/non-uuid/valid) + e2e:d3_invalid_mother_id_blocked_client_side_before_submit | unit+e2e | ✓ passing |
| D-3 422 invalid_mother mapped | tech.md | walk_in_client:d3_maps_422_invalid_mother | unit | ✓ passing |
| Operator-only route guard (authzFetch→/403) | tech.md threat model | e2e:operator_only_route_guard_403_redirects_to_403 | e2e | ✓ passing (ADDED by verify) |
| Required UI states (loading→form, error+retry) | ux.md | e2e:loading_then_form_and_error_retry | e2e | ✓ passing |
| Transport fault → error | contract | walk_in_client:maps_a_transport_fault_to_error | unit | ✓ passing |
| Active-set reads (services/providers/rooms ?status=active) | tech.md | walk_in_client: 4 active-set read tests | unit | ✓ passing |
| i18n runtime pattern (useT, no hardcoded locale) | CLAUDE.md/ux | i18n_no_hardcoded_locale (guard) + i18n.test.ts (ka+en key parity, no empty) | unit | ✓ passing |

### Gap Analysis (filled by verify — tests only, no product-code change)

- **EDGE-2 no-free-ROOM branch** — only the no-*providers* branch was e2e-tested. The `noRooms` path is
  a distinct code path with a distinct i18n key (`walkin.availability.noRooms`). Added
  `edge2_no_free_room_blocks_creation` (symmetric: create disabled, "No free rooms…" notice). Passes.
- **Operator-only route guard at the walk-in console** — `authzFetch`'s 403→/403 behavior was unit-tested
  generically in `authz_fetch.test.ts`, but no test proved the walk-in console specifically bounces a
  non-operator before the form renders (an explicitly required assertion + tech.md threat-model UI gate).
  Added `operator_only_route_guard_403_redirects_to_403` (403 on the active-set reads ⇒ `/403`, form never
  paints). Passes.

### Code Review (Phase 3b — diff vs tech.md contract + spec.md ACs)

| Finding | Severity |
|---|---|
| Contract conformance — `CreateWalkInPayload` mirrors `CreateWalkInRequest` verbatim (motherId/serviceId/providerId/roomId, optional startAt, endAt). Outcome mapping 201→created / 409 slot_unavailable{conflictOn} / 422 invalid_window\|inactive_resource\|invalid_mother matches the Typed Contract Slot exactly. | none (conforms) |
| D-2/AC-4 fidelity — `validateWalkInWindow` checks ONLY end>start; no lead/horizon. Explicitly proven by a 60-day-future accepted case. | none (correct) |
| D-3 — motherId is a shape guard only (UUID); code + comments correctly state the backend is authority (role='mother'); never sourced from session. | none (correct) |
| authz — every read (services/providers/rooms) + the create route through `authzFetch`; a 403 redirects to /403 before any paint; `AuthzRedirect` swallowed in load + submit so no half-populated screen. | none (correct) |
| Golden race (FE side) — the 409 loser surfaces a recoverable Resource-busy notice, states "nothing was created", and clears the conflicting resource so the operator picks another (AC-2/EDGE-1). `aria-live="assertive"`. | none (correct) |
| i18n runtime — all copy via `useT()`/`t(key)`; hardcoded-locale guard passes; ka+en parity + no-empty enforced by i18n.test.ts. | none (correct) |
| Coral Crush tokens — all styling via CSS vars (--color-primary, --space-*, --radius-pill); no raw hex. WCAG: role=status/alert, aria-live, aria-invalid/aria-describedby on fields, aria-busy on submit. | none (correct) |
| Documented deviation accepted — no `/availability` endpoint; manual provider/room selection per UX-D3 (v1). Availability is surfaced as empty-list "no free resource" notices (EDGE-2), consistent with tech.md. | none (accepted) |
| Silent early-returns in onSubmit before setSubmitting(true) (missing service/provider/room) give no inline feedback — but the submit button is disabled when resources/services are empty, and mother/window errors do surface. | advisory (non-blocking) |

**Blocking findings: 0. Advisory: 1 (non-blocking).**

### Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass | 0 (walk-in) | Unit: `pnpm --filter @nanuna/web test` ⇒ 309/309 pass across 24 files (walk_in_client 24, i18n_no_hardcoded_locale 2, i18n parity 6, landing 6). Typecheck: `tsc --noEmit` clean. e2e (walk_in_booking): 9/9 pass. Full e2e: 177/180 — the 3 failures (home.spec hero copy, verify.spec ×2) are PRE-EXISTING on a clean origin/main baseline (reproduced with no walk-in code) and unrelated to this story. |

### Failure Log

(none for walk-in.) The 3 full-e2e failures — `home.spec.ts:3` (landing hero copy "Beauty & wellness…"
vs current "Self-care for moms.") and `verify.spec.ts:32,41` (/verify page) — were reproduced on a
**clean origin/main worktree with no walk-in code**, proving they are pre-existing main-branch issues
outside this story's scope, not a regression introduced by us_walk_in_booking. Both specs are
byte-identical between this branch and origin/main.

### Coverage Summary (fe)

- ACs covered: 5/5 (all passing) — acceptance-coverage gate: **PASS**, uncovered: none
- EDGEs covered: EDGE-1 (409 surfaced), EDGE-2 (provider+room), EDGE-3 (inactive+window) fully fe-covered;
  EDGE-4 (lifecycle) is DB/be-lane owned. No EDGE uncovered without an out-of-scope owner.
- i18n guard (`i18n_no_hardcoded_locale`): **PASS**; ka+en parity + no-empty: PASS
- Code review: 0 blocking, 1 advisory
- Tests added by verify (fe): 2 (edge2_no_free_room_blocks_creation, operator_only_route_guard_403_redirects_to_403)
- Sensitivity: false → merge fe PR + advance test→done (no security stage)

