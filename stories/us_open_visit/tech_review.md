---
story_id: us_open_visit
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Open the single visit on arrival

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (create on no-open) | yes — Proposed Approach idempotent-open step 2; 201 created:true | yes — Happy path "Open for a mother with no open visit" | ok |
| AC-2 (reuse existing) | yes — step 3 read-back, 200 created:false, no audit/event | yes — Happy path "Re-open … no second row" | ok |
| AC-3 (DB-enforced single-open) | yes — partial-unique `visits_one_open_per_mother`; ON CONFLICT resolves to reuse, never 500 | yes — Failure modes "Concurrent open … exactly one row" | ok |
| AC-4 (operator-only + valid mother) | yes — role guard reception_admin/admin; in-txn role='mother' validation; opened_by from session | yes — Failure modes "403" and "404 unknown_mother" | ok |
| EDGE-1 (concurrent open race, §M+3.2) | yes — partial-unique + read-back | yes — **mandatory** parallel-transaction test | ok |
| EDGE-2 (prior settled/payment_pending) | yes — index scopes only status='open' | yes — Boundary "Prior visit in settled" | ok |
| EDGE-3 (unknown/non-mother) | yes — 404 unknown_mother, no write | yes — Failure modes | ok |
| EDGE-4 (total_gel at open) | yes — D-4 total_gel=0 tetri | yes — Boundary "total_gel is 0 at open" | ok |

## Findings

### F-1 (advisory · concurrency) — ON CONFLICT inference against a partial unique index
The race-safe core depends on `INSERT … ON CONFLICT … DO NOTHING` correctly targeting the *partial*
unique index. Postgres requires either the `ON CONSTRAINT visits_one_open_per_mother` form or a
repeated `WHERE status='open'` predicate for arbiter inference; the design pins the named-constraint
form and self-flags this as RISK-1, with the mandatory parallel-transaction test asserting the
reuse (not 500) outcome. Already mitigated — recorded only so the build engine does not silently use
the column-inference form.
**Suggested fix:** none required; keep the `ON CONSTRAINT` form and keep the race test asserting `created:false`, not an error.  **Ref:** AC-3 / §M+3.2

### F-2 (advisory · multi-tenancy) — RLS operator-write policy phrasing
RLS grants mother own-row read (`mother_id = auth.uid()`) and operator read+write. The design relies
on the JWT role guard as the primary authz and RLS as defence-in-depth; the operator write policy
should be expressed against `app_metadata.role IN ('reception_admin','admin')` (not service-role
bypass alone) so a compromised non-service operator token still cannot write outside policy.
**Suggested fix:** state the operator RLS predicate explicitly in the migration, not "via role policy."  **Ref:** §3 / AC-4

## Verdict
pass — Every AC-N and EDGE-N is addressed in the design and covered by a Test Charter scenario. The
§M+3.2 golden race is defeated at the database (partial-unique `(mother_id) WHERE status='open'`) with
an idempotent `ON CONFLICT DO NOTHING` + read-back, and a mandatory parallel-transaction test is
charted. Money is integer minor units (tetri); the typed contract is complete; `opened_by` is
session-derived; sensitivity:true correctly flags the tab-birth + operator-authz boundary. Two
advisory notes only. Advancing to dev.
