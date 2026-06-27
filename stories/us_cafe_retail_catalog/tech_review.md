---
story_id: us_cafe_retail_catalog
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 1
sensitivity_confirmed: false
---

# Independent design review — Manage café & retail catalog

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (create item) | yes — POST validates kind/name/price>0; active=true; audit created | yes — Happy path "Create an item" | ok |
| AC-2 (edit; non-retroactive) | yes — PATCH name/price; audit before/after; snapshot enforced in us_post_charges | yes — Happy path "Edit" + Boundary "price edit of posted item" | ok |
| AC-3 (deactivate-not-delete when referenced) | yes — PATCH active=false soft mark; no DELETE endpoint | yes — Boundary "Deactivate referenced item … no DELETE" | ok |
| AC-4 (operator-only; only active postable) | yes — role guard on writes; `?active=true` picker source | yes — Failure "403"; Boundary "?active=true filter" | ok |
| EDGE-1 (deactivate referenced) | yes — soft mark preserves source_ref | yes — Boundary case | ok |
| EDGE-2 (reactivate) | yes — PATCH active=true, same row/id | yes — Happy path "Reactivate" | ok |
| EDGE-3 (price edit non-retroactive) | yes — snapshot in us_post_charges; catalog edit untouches line_items | yes — Boundary case | ok |
| EDGE-4 (invalid data) | yes — Zod + DB CHECK price>0, non-blank name, kind enum | yes — Failure "Invalid data" | ok |

## Findings

### F-1 (advisory · schema) — non-retroactive pricing correctness is owned by a sibling story
The "future postings only" guarantee (AC-2/EDGE-3/D-3) is not enforced here — it depends entirely on
`us_post_charges` snapshotting `amount_gel` at post time and never recomputing from the catalog. The
design self-flags this (RISK-1) and both stories' contracts state the invariant. The cross-story
dependency is real but correctly placed; the only residual risk is a future read-time-recompute
regression, which the snapshot test in `us_post_charges` guards.
**Suggested fix:** none required; keep the snapshot assertion as a hard test in `us_post_charges` and the cross-reference in both contracts.  **Ref:** AC-2 / D-3

## Verdict
pass — Straightforward CRUD with the two integrity rules correct: deactivate-never-delete (no DELETE
endpoint, soft `active=false`) preserves the `LINE_ITEMS.source_ref` reference, and non-retroactive
pricing is enforced via post-time snapshotting in the sibling story. Prices are integer minor units
(tetri), VAT-inclusive, guarded by DB CHECK (`price_gel > 0`, non-blank name). All writes operator-only
and audited as money-field changes (§M+2).

**sensitivity:false confirmed.** This story moves no money and touches no tab — it is reference-data
management. It introduces no PII, no credentials/tokens, no authorization-bypass surface beyond the
operator guard already present, and no public mother-facing endpoint (mothers never read the catalog
directly). The money-handling stories (open/close/post/void) carry sensitivity:true; this one
correctly does not. The Security stage is appropriately skipped for this story. One advisory note only.
Advancing to dev.
