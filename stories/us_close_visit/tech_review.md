---
story_id: us_close_visit
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: true
---

# Independent design review — Close visit & finalize the tab (amended: MVP desk-payment model)

Re-review of the design after it was amended to add the **MVP desk-payment settlement** path
(`closed → settled` via `reception_admin` mark-paid, emitting `billing.visit.settled`). Reviewed with
fresh adversarial eyes against `spec.md`, `business_logic.md §10` (refined MVP desk-payment model),
§M+3.2/§M+3.4, and the **downstream `us_receipt_email` consumer** that now binds to
`billing.visit.settled`. The producer must genuinely emit that event — it does.

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (sum non-voided → VAT-incl total + audit) | yes — Close step 3 `SUM(amount_gel) WHERE voided_at IS NULL` (tetri, VAT-incl); step 5 audit before/after | yes — Happy "Close … several non-voided line items" | ok |
| AC-2 (settlement, not a charge in billing) | yes — close emits `billing.visit.closed`; mark-paid records desk payment + emits `billing.visit.settled`; billing never moves money (D-1). §10 refined to MVP desk model — desk mark-paid is the resolved settlement act, not a wallet charge | yes — Happy "mark-paid (desk)"; Integration "payments not in scope (Wave 2)" | ok |
| AC-3 (blocked while child in care) | yes — Close step 2 in-txn `custody_records … status='in_care'`, 409 children_in_care, no total/event/audit | yes — Failure "Child still in_care blocks close" | ok |
| AC-4 (zero-total close) | yes — Close step 3 ⇒ 0 when none; subsequent mark-paid settles for 0 | yes — Happy "no non-voided line items ⇒ total 0" | ok |
| AC-5 (operator-only; only open closes; idempotent) | yes — role guard; conditional `UPDATE … WHERE status='open'` (close) / `WHERE status='closed'` (mark-paid); no-op on already-transitioned | yes — Failure "403"; Boundary "Re-close … no-op", "Idempotent re-mark" | ok |
| EDGE-1 (child in care safety invariant) | yes — hard reject, no override, in-txn re-check after FOR UPDATE | yes — "child slips into in_care between review and confirm" | ok |
| EDGE-2 (concurrent close / concurrent mark-paid) | yes — conditional `WHERE status='open'`/`WHERE status='closed'` + visit-derived keys | yes — **mandatory** parallel-txn tests for both close and mark-paid | ok |
| EDGE-3 (void in close window) | yes — sum computed at close from current `voided_at` | yes — Boundary "void lands just before close" | ok |
| EDGE-4 (settlement fails downstream) | n/a in MVP (no auto-charge) — `payment_pending` reserved for Wave 2; desk mark-paid has no charge to fail | yes — Wave-2 deferral documented (RISK-2, D-4) | ok |
| EDGE-5 (re-close settled/closed) | yes — idempotent no-op | yes — Boundary "Re-close … no re-sum" | ok |
| §10 NEW: settle-before-close rejected | yes — mark-paid requires `status='closed'`; `open` ⇒ `409 visit_not_closed` (INV/EDGE-7) | yes — Failure "Settle-before-close rejected" | ok |
| §10 NEW: `billing.visit.settled` emitted once (receipt producer) | yes — emitted on real `closed → settled` only, key `visit:<id>:settle`, `payment_method:'desk'`; NOT on re-mark/no-op | yes — Integration "Event bus (billing.visit.settled) assert exactly once" | ok |

## Producer ↔ consumer contract check (mark-paid → billing.visit.settled → us_receipt_email)
The amendment's central purpose is to give the settlement receipt a real producer. Verified:
- **Event genuinely emitted in MVP.** `closed → settled` is reachable in MVP **only** via desk
  mark-paid (D-4); on that transition `billing.visit.settled` fires. The prior "park at
  `payment_pending`, never reach `settled`" model (which left the receipt with no producer) is
  explicitly rejected (D-4). Producer is sound.
- **Shape matches the consumer.** Producer emits
  `{ visit_id, mother_id, total_gel, payment_method, idempotency_key }` with
  `idempotency_key='visit:<id>:settle'`. `us_receipt_email`'s handler (`@OnEvent('billing.visit.settled')`)
  consumes exactly that — and deliberately reads `to_email` back from identity by `mother_id` rather
  than expecting billing to supply it. Field names, types (tetri integer `total_gel`), and the
  `payment_method` enum (`desk` MVP / `wallet` Wave 2) align. No mismatch.
- **Exactly-once at the seam.** Producer guarantees one emit per real settle (conditional update +
  visit key, §M+3.4); consumer additionally de-dupes via `dedupe_key='settlement_receipt:<visit_id>'`.
  Defence in depth — correct.
- **Wave 2 stability.** Wave 2 wallet auto-charge (`us_settle_visit`) emits the **same** event on the
  **same** transition (D-5), so the receipt consumer never re-anchors. Sound forward contract.

## Findings

### F-1 (advisory · concurrency) — narrow check-in-during-close window on the safety gate
Carried forward, unchanged by the amendment. The §10 gate reads `custody_records WHERE status='in_care'`
inside the close txn after `FOR UPDATE` on the *visit* row. A concurrent child check-in inserts a
*different* row and is not blocked by the visit lock, so a check-in committing between the gate read
and close commit could leave an `in_care` child on a freshly-closed visit. The design names this
(RISK-3) and charts a test, but the durable fix lives on the childcare check-in path, which must assert
the visit is still `open`. Non-blocking here; should be a binding contract on the check-in story.
**Suggested fix:** record an explicit contract requirement on the childcare check-in story: "check-in must verify the visit is `status='open'` (ideally `FOR UPDATE` on the visit) so it serializes against close." Reference it from DEP-2.  **Ref:** AC-3 / §10 / §M+3.3

### F-2 (advisory · schema) — `ALTER TYPE … ADD VALUE` is forward-only and cannot run mid-transaction
New, introduced by the amendment. Migration step 1 (`ALTER TYPE visit_status ADD VALUE IF NOT EXISTS 'closed'`)
is correctly flagged as forward-only (an added enum value cannot be dropped; "reversibility" = leaving
it unused), which is honest. Two operational notes for the build engine: (a) in Postgres, `ALTER TYPE …
ADD VALUE` historically **cannot run inside a transaction block** with the new value used in the same
txn — drizzle-kit/supabase migrations must run this statement in its own migration (or autocommit)
*before* any code/seed references `'closed'`; (b) the design also notes `us_open_visit` shipped the enum
as `{open, payment_pending, settled}` (no `closed`) while business_logic.md §M lists `{open,
payment_pending, settled}` — this story is the canonical owner that adds `'closed'`. Neither risks a
wrong/unsafe system; both are sequencing hygiene the migration already half-documents.
**Suggested fix:** keep the `ADD VALUE` in a standalone migration (no value-usage in the same txn); note in business_logic.md §M that the canonical enum is `{open, closed, settled}` (+ reserved `payment_pending` for Wave 2) so the doc and schema agree.  **Ref:** Schema-source note / §M

### F-3 (advisory · schema) — `payment_pending` reserved but undecided in the enum
Carried forward / refined. The MVP lifecycle is clean `open → closed → settled` and `payment_pending`
is unused in MVP (reserved for Wave 2 auto-charge-failed). The design leaves it ambiguous whether the
value is added to the enum now (reserved) or in Wave 2. Either is safe for MVP since no MVP path sets
it, but the build engine should pick one deterministically to avoid a later mid-flight `ADD VALUE`.
**Suggested fix:** decide now — keep `payment_pending` in the enum as a documented-reserved value (no MVP writer) so Wave 2 needs no enum migration; or drop it from the canonical enum and add it in Wave 2.  **Ref:** D-4 / RISK-2

## Verdict
pass — The amendment is sound. The MVP desk-payment model is coherent and faithful to the refined §10:
visit lifecycle `open → closed → settled`; **close** finalizes the VAT-inclusive integer-tetri total
from non-voided line items, stays hard-blocked while any `CUSTODY_RECORD` is `in_care` (cross-read
inside the close txn, FOR UPDATE on the visit, named-children reject, no override), and emits
`billing.visit.closed`. The **new mark-paid** action is operator-only on a `closed` visit, records
`payment_method='desk'` + `settled_by` + `settled_at`, moves `closed → settled`, and emits
`billing.visit.settled` exactly once (conditional `WHERE status='closed'` + visit-derived key
`visit:<id>:settle`); idempotent re-mark is a no-op, and settle-before-close is rejected
`409 visit_not_closed`. The §M+3.2 single-open partial-unique index (owned by `us_open_visit`) is
untouched and intact. Schema additions are additive and reversible (modulo the inherently forward-only
enum `ADD VALUE`, correctly disclosed). sensitivity:true is correct (money finalization + settlement +
safety gate). The producer↔consumer contract for `us_receipt_email` is genuinely satisfied — the
receipt now has a real, exactly-once producer with a matching event shape. Three advisory notes, zero
blocking. Advancing to dev.
