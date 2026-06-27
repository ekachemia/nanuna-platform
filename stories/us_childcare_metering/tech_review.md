---
story_id: us_childcare_metering
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: false
---

# Independent design review — Meter childcare into a charge

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 metered_minutes computed once at release | yes — guarded UPDATE WHERE metered_minutes IS NULL | yes — Happy path #1; Failure EDGE-1 | ok |
| AC-2 per hour, ceil to 30, min 30, VAT-incl GEL | yes — meterMinutes/billedGel pure fns | yes — Boundary unit tests (12→30, 30m01→60, 1h05→90, billedGel) | ok |
| AC-3 childcare line item on open visit + audit | yes — insert LINE_ITEMS type=childcare source_ref=custody_id | yes — Happy path #1 | ok |
| AC-4 each child meters/bills independently | yes — one event per record → one value + one row | yes — Happy path #2 | ok |
| AC-5 child in care blocks visit close | yes — invariant for billing us_close_visit (NOT EXISTS in_care) | yes — "close-block invariant" (cross-ref) | ok (cross-service) |
| EDGE-1 concurrent/retried metering (§M+3.4) | yes — guarded UPDATE + partial UNIQUE line_items(source_ref) WHERE type=childcare | yes — Failure EDGE-1 MANDATORY real-parallel | ok |
| EDGE-2 sub-minimum duration | yes — max(30, ...) floor | yes — Boundary 12→30 | ok |
| EDGE-3 exactly-on-boundary | yes — ceil semantics (60m bills 60, not 90) | yes — Boundary 60m00→60 / 60m01→90 | ok |
| EDGE-4 missing/non-monotonic timestamps | yes — guard ⇒ no charge + metering_skipped audit | yes — Failure EDGE-4 | ok |

## Findings

### F-1 (advisory · schema/idempotency) — Partial-unique violation swallow must not mask a legitimate distinct charge
The exactly-once guarantee rests on the guarded UPDATE (`WHERE metered_minutes IS NULL`) AND the
partial UNIQUE on `line_items(source_ref) WHERE type='childcare'`, both keyed on `custody_id`. The
design says a duplicate-insert unique violation "is swallowed as a no-op." That is correct for the
retry case, but the swallow should be **narrowly** scoped to the `(source_ref) WHERE type='childcare'`
constraint by name — a blanket catch of any unique violation in that transaction could hide an
unrelated constraint failure (e.g. a future FK/check) and silently drop a real charge. **Suggested
fix:** tech.md should specify the swallow is gated on the named index `uniq_line_item_childcare_source`
(constraint-name match), not any `unique_violation`. **Ref:** §M+3.4 / EDGE-1 / D-4

### F-2 (advisory · concurrency) — "Meter at release only" relies on close-block; no fallback sweep is intentional but the failure window should be named
D-5 meters at release and uses the §10 close-block as the safety net (no separate close-time pass).
This is sound given AC-5, but the design does not name the one residual window: a release whose
`childcare.custody.released` event is emitted but whose metering handler fails *after* the row flipped
to `released` (so the child is no longer `in_care` and the close-block no longer protects it). The
guarded UPDATE makes a retry safe, but tech.md should state the retry/redelivery guarantee for the
in-process event (at-least-once delivery + the metered_minutes-IS-NULL guard) so a dropped event cannot
silently lose a charge. **Suggested fix:** state the event redelivery semantics that close the
release-succeeded-but-metering-failed gap. **Ref:** §M+3.4 / §10 / D-5 / DEP-1

## Verdict
pass: every AC and EDGE is addressed and charter-covered. The §M+3.4 exactly-once guarantee is genuinely
defeated by two independent declarative guards (the `metered_minutes IS NULL` guarded UPDATE and the
partial UNIQUE childcare line-item index, both keyed on `custody_id`, in one atomic transaction) with a
mandatory non-skippable real parallel-transaction test (EDGE-1) asserting one value, one line item, one
money audit. The §8 rounding rules are correct on every boundary (verified: 12→30, 30m01→60, 60m00→60,
60m01→90, 1h05→90). EDGE-4 bad-timestamp guard prevents zero/negative charges. AC-5 close-block invariant
is correctly delegated to billing's us_close_visit with the childcare-side state asserted here.
`sensitivity: false` is **appropriate**: this is a headless internal event handler with no sensitive
child data on the path and no external auth surface; it is a money path, but the risks are functional
correctness (exactly-once, rounding) covered by mandatory tests plus a §M+2 money audit — not a security
threat surface warranting the Security stage. Two advisory notes; 0 blocking — advancing to dev.
