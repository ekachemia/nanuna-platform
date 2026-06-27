---
story_id: us_cancel_reschedule
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: false
---

# Independent design review — Cancel / reschedule / no-show

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (free cancel >24h) | yes — server-time `(start_at-now())>=24h`, fee stays NULL, window freed | yes — Happy path "Cancel >24h … window freed" | ok |
| AC-2 (late cancel fee) | yes — set cancellation_fee_gel=config, emit `scheduling.booking.cancelled` | yes — Happy path "Cancel within 24h … fee + event" | ok |
| AC-3 (no-show fee, operator) | yes — operator-only, status='booked' + start_at passed → no_show + fee | yes — Happy path "Operator marks passed booked no_show" | ok |
| AC-4 (reschedule re-checks §M+3.1) | yes — single atomic `UPDATE`, EXCLUDE re-validates | yes — Happy path "Reschedule … via UPDATE … old window freed" | ok |
| AC-5 (reschedule horizon/lead) | yes — reuses D-1 horizon/lead | yes — Boundary "reschedule horizon/lead boundaries" | ok |
| AC-6 (owner or operator only) | yes — RolesGuard + ownership re-check + RLS own-row | yes — Threat-vector IDOR; integration "mother-owner vs reception_admin" | ok (see F-2) |
| EDGE-1 (reschedule collision, atomic) | yes — atomic UPDATE; original unchanged on conflict | yes — Failure (MANDATORY) "reschedule collision (atomic), real parallel txns, X still in original window" | ok |
| EDGE-2 (24h boundary inclusive) | yes — inclusive at exactly 24h | yes — Boundary "exactly start_at-24h ⇒ free; 23h59m ⇒ fee" | ok |
| EDGE-3 (double cancel idempotent) | yes — read-before-write no-op, no second fee | yes — Boundary "already_cancelled no-op" + Failure "concurrent double-cancel ⇒ no double fee" | ok |
| EDGE-4 (in_progress/done not cancellable) | yes — assert status='booked' | yes — Boundary "cancel/reschedule on in_progress/done ⇒ 422" | ok |
| EDGE-5 (reverse no-show pre-settlement) | yes — operator-only reverse, clears fee, correction signal | yes — Boundary "operator reverses no_show before settlement" | ok |

## Findings

### F-1 (advisory · concurrency) — reschedule-as-atomic-UPDATE is the correct construction
This was the highest-risk item in the story and the design gets it right. Reschedule is a single
`UPDATE bookings SET start_at,end_at,provider_id?,room_id? WHERE id=:id`, NOT delete-old + insert-new.
Because the `EXCLUDE` constraints operate on the live row, the constraint re-validates the new window
atomically; on `exclusion_violation` (23P01) the UPDATE aborts and the row is left entirely unchanged
(no half-moved state — EDGE-1). The rejected-alternative (delete+insert, RISK-1) is correctly called
out as non-atomic. The mandatory charter uses real parallel transactions and asserts X still occupies
its ORIGINAL window after a lost reschedule, plus a "reschedule vs new INSERT" race proving reschedule
shares the §M+3.1 constraint space. Atomicity verified. No gap.
**Suggested fix:** none. **Ref:** AC-4 / EDGE-1 / RISK-1

### F-2 (advisory · multi-tenancy) — ownership re-check beyond RLS is specified; pin the 404-vs-403 path
AC-6 is well handled: RolesGuard + RLS own-row + an explicit service-layer ownership re-check, and a
mother acting on another mother's booking is rejected. Note for the build engine: with RLS hiding the
row, a mother targeting another mother's booking id will see a row-not-found (404) rather than a 403 —
the design acknowledges "RLS hides the row → 404/403." That is acceptable (and arguably better, it
avoids existence disclosure), but the charter should assert the concrete status so the behavior is
deterministic. Advisory, not blocking — no path lets a mother actually act on another's booking.
**Suggested fix:** pin the expected status (404 from RLS row-hide vs 403 from the service re-check) in
the charter for the IDOR case. **Ref:** AC-6

### F-3 (advisory · idempotency) — concurrent double-cancel relies on read-before-write; confirm single-row guard
EDGE-3 idempotency is correct for the sequential case (re-cancel ⇒ `already_cancelled`, no second fee).
For the *concurrent* double-cancel the charter asserts "exactly one applies the fee + audit." The design
leans on "read-before-write / single-row update." To make that race truly safe the UPDATE must be
guarded so only the transaction that transitions `booked → cancelled` applies the fee — e.g.
`UPDATE ... SET status='cancelled', cancellation_fee_gel=... WHERE id=:id AND status='booked'` and treat
"0 rows affected" as the already-cancelled no-op. A plain read-then-write without the `status='booked'`
predicate has a small TOCTOU window where both could record a fee. The charter test exists; the design
should name the conditional-UPDATE guard so the build engine implements it correctly.
**Suggested fix:** specify the conditional `WHERE id=:id AND status='booked'` (rows-affected = the
winner) for cancel/no-show so the concurrent-double-cancel test passes deterministically and no double
fee is possible. **Ref:** EDGE-3 / NFR-3

## Verdict
**pass** — Contract is sound and fully covered. The two hardest items are correct: reschedule is a
single constrained atomic `UPDATE` (no delete+insert, no half-moved state, original untouched on
conflict — EDGE-1, with a mandatory real-parallel-transaction test), and cancel is idempotent with no
double fee. The 24h cutoff is inclusive and server-time evaluated; cancelled/no_show correctly free the
window via the partial `WHERE`; no-show and reverse-no-show are operator-only. Sensitivity `false` is
correct: this story changes booking STATE and RECORDS a fee, but no money moves here — the fee is
signalled to billing via `scheduling.booking.cancelled` and payments charges at settlement; no PII
beyond a mother reference scoped by §3, no credentials, no authz-model change. F-3 (conditional-UPDATE
guard for the concurrent cancel) is an implementation-precision note the build/verify engines should
honor, not a design defect. Advancing to dev.
