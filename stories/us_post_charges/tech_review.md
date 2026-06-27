---
story_id: us_post_charges
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Post charges to the tab

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (reception posts café/retail; snapshot amount; audit) | yes — POST line-items: lock visit, active check, snapshot `price*qty`, audit | yes — Happy path "posts an active café item" + qty 3 | ok |
| AC-2 (service from booking.done) | yes — handler creates type=service, source_ref=booking_id, amount from event | yes — Happy path "scheduling.booking.done" | ok |
| AC-3 (childcare from custody.released) | yes — handler creates type=childcare, source_ref=custody_id, amount=billed_gel | yes — Happy path "childcare.custody.released" | ok |
| AC-4 (open-visit only; operator; active only) | yes — FOR UPDATE + status='open' assert; role guard; active assert | yes — Failure "visit_not_open", "403", "item_unavailable" | ok |
| EDGE-1 (no open visit) | yes — D-4 surface/dead-letter, never attach/drop, never auto-open | yes — Failure "event arriving with no open visit" | ok |
| EDGE-2 (duplicate event delivery / café repeats) | yes — partial-unique `(visit_id,source_ref) WHERE type IN(service,childcare)` + ON CONFLICT; café not de-duped | yes — Boundary "duplicate event ⇒ one row"; "same café twice ⇒ two rows"; **mandatory** parallel-transaction test | ok |
| EDGE-3 (post races with close) | yes — FOR UPDATE + status='open' rejects | yes — Failure "Post/event to a visit not open" | ok |
| EDGE-4 (deactivated/unpriced item) | yes — active=true assert, 409 item_unavailable | yes — Failure "deactivated catalog item" | ok |

## Findings

### F-1 (advisory · idempotency) — event de-dupe relies on a non-null source_ref
The exactly-once guarantee for event-driven charges is the partial-unique index on
`(visit_id, source_ref) WHERE type IN ('service','childcare')`. `source_ref` is declared nullable
(it is genuinely null for no other type here, but the column allows NULL). Because Postgres treats
NULLs as distinct in a unique index, a service/childcare insert with a null `source_ref` would bypass
de-dupe and could double-charge on redelivery. In practice the handlers always set `source_ref` from
`booking_id`/`custody_id`, so this is not a live path — but the constraint is load-bearing for §M+3.4
and should be defended at the schema level, not only by handler discipline.
**Suggested fix:** add a CHECK that `source_ref IS NOT NULL` when `type IN ('service','childcare')` (or make the event handlers reject a null source_ref before insert). Keep the parallel-transaction test asserting exactly one row.  **Ref:** EDGE-2 / §M+3.4

### F-2 (advisory · threat-model) — forged/tampered event amount in Wave 2
The threat table notes producers compute amounts and the in-process monolith bus is trusted, with a
correct caveat that a Wave 2 external bus must sign/validate event payloads. For MVP (in-process) this
is acceptable; recorded so the Wave 2 bus migration carries the signing requirement forward.
**Suggested fix:** carry the "external bus must authenticate/sign producer events" requirement into the Wave 2 bus story.  **Ref:** §M+3.4 / Threat Model

## Verdict
pass — All four `LINE_ITEMS.type`s attach to the single open visit; every AC/EDGE is addressed and
charted. Event-driven exactly-once is enforced at the database (partial-unique `(visit_id, source_ref)`
for service/childcare + `ON CONFLICT DO NOTHING`), with café/retail correctly excluded so repeats are
allowed, and a mandatory parallel-transaction de-dupe test is charted (§M+3.4). Amounts are snapshotted
at post in integer minor units (tetri), VAT-inclusive; the open-visit boundary is enforced under
`FOR UPDATE`; operator-only writes and RLS scope the tab. sensitivity:true correct. Two advisory notes
only (the strongest, F-1, hardens the de-dupe constraint against a null source_ref). Advancing to dev.
