---
story_id: us_cancel_reschedule
layer: be
verdict: PASS
suite: 526 passed / 65 files (0 failures)
typecheck: clean
recovered_by: main-session driver (verify-engine subagent crashed on connection-close 3× before completing; deterministic tail — merge origin/main, full suite, coverage, merge — completed in the driver session per the standing manual-recovery approval)
---

# Verify — us_cancel_reschedule [be]

## Acceptance-coverage matrix (hard gate — every AC → ≥1 passing test)

| AC / EDGE | Test(s) | Status |
|---|---|---|
| AC-1 cancel a booking (+ audit, event) | `cancel-reschedule.test.ts` ac1_* | ✓ |
| AC-2 reschedule to a new slot (re-checks §M+3.1 no-double-book) | ac2_* + `cancel-reschedule-race.test.ts::edge1_reschedule_race_atomic` (two reschedules onto one window → one wins, loser unchanged) + `reschedule_vs_new_booking_race` | ✓ |
| AC-3 no-show (requires passed start) | ac3_no_show_requires_passed_start | ✓ |
| Cancellation fee = 50% of booked service price (integer tetri, half-up) | fee tests (₾60 → 3000 tetri; 4999 → 2500 half-up) | ✓ |
| Tenant scoping (mother cancels/reschedules only her own booking) | tenancy tests → 403 cross-mother | ✓ |
| EDGE idempotent concurrent double-cancel | `cancel-reschedule-race.test.ts::concurrent_double_cancel` (one fee, one audit) | ✓ |
| EDGE-5 reverse no-show (no_show → booked, fee cleared) | edge5_reverse_no_show | ✓ |

## Golden races (real parallel transactions)
- **Reschedule atomicity (§M+3.1):** two concurrent reschedules onto one window → exactly one wins, loser stays on its original window; reschedule-vs-fresh-INSERT into the same window → one wins. The GiST EXCLUDE constraint is the arbiter.
- **Double-cancel exactly-once:** two concurrent cancels of one booked booking → exactly one cancellation fee + one audit.

## Diff review (semantic, beyond tests)
- Reschedule = atomic single UPDATE, maps `23P01` → 409; loser left untouched. Cancellation fee `round(service.price_gel * 0.5)` tetri; `FOR UPDATE` guards idempotent cancel + no-double-fee. Audit on every state change (in-txn); `scheduling.booking.cancelled` emitted post-commit via a non-throwing publisher. Money integer tetri throughout. No new migration (reuses bookings 0011 + existing `cancellation_fee_gel`). sensitivity:false — money is recorded, never moved here.

## Run results
- Story-scoped: `cancel-reschedule.test.ts` + `cancel-reschedule-race.test.ts` → **27 passed** (incl. 3 real parallel-txn races).
- **Full api suite (regression, serialized, DB_POOL_MAX=6): 526 passed / 65 files, 0 failures.**
- Typecheck: clean (`tsc --noEmit`).

## Verdict
**PASS.** All ACs/EDGEs covered; both golden races proven; no regression across the full suite. Merge be PR #87; hand off to fe lane (sensitivity:false → done after fe verify, no security).

---

# Verify — [fe]

_Verify engine (fe), 2026-07-04. Detached worktree off `feat/fe_us_cancel_reschedule` @ `3e872a5`;
`origin/main` already contained (branch cut off `030d819` void_line_item fe — the additive
`messages.ts` / `bookings.ts` / `my-bookings.tsx` unions were already integrated, so the expected
merge conflict resolved to a no-op). PR #98, issue #21. WEB suite (Vitest jsdom + Playwright)._

## Acceptance-coverage matrix (hard gate — every AC + EDGE → ≥1 passing test)

| ID | Source | Test(s) | Type | Status |
|---|---|---|---|---|
| AC-1 free cancel (>24h) — no fee, outcome stated before confirm | spec + charter | `booking_lifecycle_client.test.ts::ac1_free_cancel_maps_200_cancelled_null_fee_and_never_sends_motherId`, `isFreeCancellation::ac1_more_than_24h_out_is_free`; e2e `cancel_reschedule.spec.ts::ac1_free_cancel_states_no_fee_before_confirm_then_cancels` | unit + e2e | ✓ |
| AC-2 late cancel (<24h) — fee, "charged at settlement" notice | spec + charter | `ac2_late_cancel_maps_200_cancelled_with_fee`, `ac2_well_within_24h_incurs_the_fee`; e2e `ac2_late_cancel_records_fee_and_shows_charged_at_settlement_notice` (asserts ₾30.00 + "at your next settlement") | unit + e2e | ✓ |
| AC-3 mark no-show (operator) + fee | spec + charter | `submitMarkNoShow::ac3_maps_200_no_show_with_fee` (+ not_passed / invalid_state); operator variant renders no-show button (`booking-detail.tsx`) | unit (bound; console read surface deferred — see note) | ✓ |
| AC-4 reschedule to a free slot (opt. provider/room), stays booked | spec + charter | `ac4_maps_200_to_rescheduled_and_never_sends_motherId`, `ac4_forwards_optional_provider_and_room_change`; e2e `ac4_reschedule_to_a_free_slot_updates_and_stays_booked` | unit + e2e | ✓ |
| AC-5 reschedule horizon/lead (≥1h, ≤30d) | spec + charter | `ac5_maps_422_out_of_horizon`; e2e `ac5_horizon_reject_422_is_recoverable` + `ac5_client_guard_blocks_sub_1h_lead_before_submit` | unit + e2e | ✓ |
| AC-6 owner-only; no `mother_id` sent; authz gate | spec + charter | cancel/reschedule tests assert `init.body` undefined / payload has no `motherId`; `authz_fetch.test.ts::ac6 403→/403` + foreign-row 403 indistinguishable | unit | ✓ |
| EDGE-1 reschedule 409 collision — original unchanged, recover | spec + charter | `edge1_maps_409_slot_unavailable_original_unchanged_with_conflictOn` (+ room + unknown attribution); e2e `edge1_collision_409_keeps_original_unchanged_and_recovers` (re-pick succeeds) | unit + e2e | ✓ |
| EDGE-2 24h boundary inclusive (=24h free, 23h59m fee) | spec + charter | `edge2_exactly_24h_out_is_free_inclusive`, `edge2_23h59m_out_incurs_the_fee` | unit | ✓ |
| EDGE-3 idempotent re-cancel — "already cancelled", no 2nd fee | spec + charter | `edge3_already_cancelled_is_a_benign_no_op_not_an_error`; e2e `edge3_already_cancelled_is_a_no_op_not_an_error` (no fee notice, no error alert) | unit + e2e | ✓ |
| EDGE-4 in_progress/done — actions hidden, "managed at visit" | spec + charter | `edge4_maps_422_invalid_state...` (cancel + reschedule); e2e `edge4_started_booking_hides_actions_and_shows_managed_at_visit_note` | unit + e2e | ✓ |
| EDGE-5 reverse no-show (operator) — fee cleared | spec + charter | `submitReverseNoShow::edge5_maps_200_booked_fee_cleared` (+ invalid_state); operator variant renders reverse button | unit (bound; console read surface deferred) | ✓ |
| Fee = tetri→₾ display, no float drift (D-2) | charter | `formatFee` (3000→₾30.00, 2500→₾25.00, null→null); `services_client.test.ts` tetriToGel/formatGel seam | unit | ✓ |
| i18n runtime pattern — all copy `useT()`, ka+en parity | FE constraint | `i18n.test.ts` (identical keys per locale, no empty strings — covers all `cr.*`); `i18n_no_hardcoded_locale.test.ts` (guard scans `app/`, incl. `booking-detail.tsx`) | unit | ✓ (guard passes) |
| Required UI states + a11y | FE constraint | e2e `loading_then_ready`, `not_found_when_booking_absent_from_own_list`, `error_state_offers_retry`; focus-trapped `role="dialog"` `aria-modal` via `Dialog`, `aria-live` outcome flash, labelled inputs (`getByLabel`) | e2e + component | ✓ |

**Coverage gate: PASS.** ACs 6/6, EDGEs 5/5 — every one maps to ≥1 passing test. No AC/EDGE deferred.

## Documented seam deviation (accepted — not a gap)

The merged backend scheduling contract exposes **no `GET /bookings/:id`** and **no operator
booking-list read endpoint** (`bookings.controller.ts` has `@Get()` list only). `apps/web/app/console/bookings/`
holds only `new/` (walk-in). So the **operator console read surface** for cancel/reschedule/no-show is
**deferred**: AC-3 (no-show) and EDGE-5 (reverse-no-show) are fully **bound + unit-tested** via the
lifecycle client and rendered through the `BookingDetail` `variant="operator"` path, but no route mounts
that variant yet. The **mother lane** (own-list is the detail source, session-scoped per AC-6) covers
AC-1/2/4/5/6 + EDGE-1/2/3/4 end to end. Per the verify brief this is **accepted, not blocking** — noted
here so the operator console read surface (a GET-by-id / operator-list endpoint) is picked up in a
follow-up.

## Diff review (Phase 3b — semantic, beyond tests)

- **Contract conformance:** the new `booking-lifecycle.ts` client maps 1:1 to the merged backend DTOs
  (cancel/reschedule/no-show/reverse); response shapes + status discriminants match. `mother_id` never
  sent (AC-6). ✓
- **Correctness:** 409→`slot_unavailable` leaves the original booking untouched (EDGE-1); `already_cancelled`
  is a benign no-op with no second fee (EDGE-3); 24h cutoff is `>= FREE_CANCEL_CUTOFF_MS` (inclusive —
  D-1/EDGE-2); a non-finite start defaults to the fee-bearing framing (safe). Server is authoritative on
  the cutoff — the client `isFreeCancellation` is a copy preview only (no client-clock bypass). ✓
- **Security:** every write routes through `authzFetch` (403→/403, no data painted on denial); no PII/secrets;
  `sensitivity:false` consistent with money-recorded-not-moved (OOS-1/OOS-2). ✓
- **Money:** integer tetri read off the response, displayed via the single `formatGel` seam — no client-side
  fee computation, no float drift. ✓
- **Advisory (non-blocking):** `my-bookings.tsx` `<Link aria-label>` embeds the raw ISO `startAt` rather than
  a localized date — cosmetic, matches the existing `<time>` rendering pattern. Not a defect.

**No blocking findings.**

## Gaps filled
None. The build's test set already covered every AC/EDGE + the FE constraints (i18n parity/guard, money
seam, required states, a11y dialogs). No new tests were added; no product code touched.

## Run results

| Suite | Result |
|---|---|
| Typecheck (`pnpm --filter @nanuna/web run typecheck`) | clean |
| Unit (`pnpm --filter @nanuna/web test`) | **396 passed / 30 files, 0 failures** (incl. `booking_lifecycle_client` 30, `i18n` parity, `i18n_no_hardcoded_locale` guard) |
| e2e story (`cancel_reschedule.spec.ts`) | **11 passed** |
| e2e full (`playwright test`) | **226 passed**, 3 failed — all pre-existing / env, **none from this story** |

**Pre-existing e2e failures (not regressions):** `verify.spec.ts` ×2 (known Supabase-env, on the ignore
list) and `post_charges.spec.ts:261 ac4_non_operator_403...` — the FE commit touches none of post_charges
and the spec is byte-identical to main; **reproduced on a clean `origin/main` checkout** (auth/session-seeding
env dependency in the console visit flow). Story-scoped surface is fully green.

## Verdict
**PASS (fe).** Coverage gate PASS (AC 6/6, EDGE 5/5); no blocking review findings; no regression attributable
to this story. `sensitivity:false` → merge FE PR #98 and advance `test→done` (no security stage).
