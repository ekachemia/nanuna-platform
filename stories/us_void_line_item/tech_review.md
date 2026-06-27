---
story_id: us_void_line_item
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 1
sensitivity_confirmed: true
---

# Independent design review — Void a line item pre-settlement

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (void excludes from total; row kept) | yes — set voided_at/by/reason; close sums only voided_at IS NULL; soft mark | yes — Happy path "Void … excluded from total at close" | ok |
| AC-2 (reason required) | yes — Zod `trim().min(1)` + optional DB CHECK | yes — Failure "empty/whitespace reason rejected"; Boundary "single-char reason" | ok |
| AC-3 (no void after settlement → refund) | yes — in-txn `status='open'` gate, 409 visit_settled | yes — Failure "void on settled/payment_pending" | ok |
| AC-4 (audit before/after) | yes — AUDIT_LOG line_item.voided before/after + reason + actor | yes — Happy path asserts audit | ok |
| AC-5 (operator-only; re-void no-op) | yes — role guard; conditional `WHERE voided_at IS NULL` | yes — Failure "403"; Boundary "re-void idempotent" | ok |
| EDGE-1 (void races close) | yes — FOR UPDATE on visit + in-txn status re-check | yes — Failure "void races with visit close" | ok |
| EDGE-2 (void service/childcare item) | yes — any type voidable; no cross-service write (no un-render/reopen) | yes — Happy path "Void a service or childcare line item" | ok |
| EDGE-3 (blank reason) | yes — Zod reject, no write/audit | yes — Failure case | ok |
| EDGE-4 (double/concurrent void) | yes — conditional update, single audit | yes — **mandatory** parallel-transaction test | ok |

## Findings

### F-1 (advisory · schema) — reason-required integrity is app-layer unless the optional CHECK ships
The required-reason rule (AC-2) is enforced by Zod at the boundary, and the migration lists the
`line_items_void_reason_ck CHECK (voided_at IS NULL OR void_reason IS NOT NULL)` as **optional**.
Since a void is a prime revenue-manipulation surface (RISK-1), the database-level guarantee that no
row can be voided without a reason should be mandatory, not optional — it closes any path that sets
`voided_at` without going through the DTO.
**Suggested fix:** promote the `line_items_void_reason_ck` CHECK from optional to part of this story's required migration.  **Ref:** AC-2 / §M+2

## Verdict
pass — Every AC/EDGE is addressed and charted. The pre-settlement boundary is enforced **inside** the
transaction (`FOR UPDATE` on the parent visit + `status='open'` re-check), which correctly closes the
race against `us_close_visit` and routes post-settlement corrections to refunds. The void is
idempotent via a conditional `UPDATE … WHERE voided_at IS NULL` (re-void / concurrent double-void is a
clean no-op preserving original metadata, single audit event), backed by a mandatory
parallel-transaction test. Reason is required, exclusion-from-total is honored by the close sum, every
real void writes `AUDIT_LOG` before/after, and voiding a service/childcare item performs no
cross-service write. sensitivity:true correct. One advisory note only. Advancing to dev.
