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
