---
story_id: us_nanuna_dashboard
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Caregiver dashboard

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 sees only her in_care children | yes — GET /dashboard scoped nanuna_id=session AND status='in_care' | yes — Happy path #1; EDGE-1 | ok |
| AC-2 safety-critical data surfaced | yes — care card returns allergies/medical/special_needs/preferences | yes — Happy path #2 | ok |
| AC-3 cannot see another Nanuna's children | yes — same scoped predicate on list + direct fetch; RLS backstop | yes — Failure EDGE-3 IDOR MANDATORY | ok |
| AC-4 log a care activity | yes — POST /activity → custody_activity + AUDIT_LOG; empty rejected | yes — Happy path #3; Boundary empty-note | ok |
| AC-5 no billing access | yes — no billing routes/joins; RLS denies nanuna billing tables | yes — Failure "no billing" RLS-denial | ok |
| EDGE-1 none assigned | yes — [] ⇒ empty state | yes — Boundary EDGE-1 | ok |
| EDGE-2 released mid-session | yes — access keyed on current in_care; ends with assignment | yes — Boundary EDGE-2 | ok |
| EDGE-3 direct-id IDOR | yes — server re-check same predicate; 403; scope from session | yes — Failure EDGE-3 MANDATORY | ok |
| EDGE-4 one record per child → one dashboard | yes — relies on §M+3.3 partial unique | yes — Boundary EDGE-4 | ok |

## Findings

### F-1 (advisory · multi-tenancy) — RLS predicate for custody_activity reuses a join that should be pinned
The `custody_activity` RLS (migration step 3) grants `nanuna` SELECT/INSERT where `nanuna_id =
auth.uid()` **and** "the child has a current in_care row assigned to her." The second clause requires a
correlated subquery against `custody_records` inside the RLS policy. This is correct in intent (it ends
read access to past activity once the assignment ends, matching EDGE-2), but a policy that joins another
table is easy to get subtly wrong and is performance-sensitive. **Suggested fix:** tech.md should write
the exact policy `USING`/`WITH CHECK` predicate (the `EXISTS (SELECT 1 FROM custody_records cr WHERE
cr.child_id = custody_activity.child_id AND cr.nanuna_id = auth.uid() AND cr.status='in_care')` form) so
build implements one canonical predicate and the IDOR test exercises the activity path too, not only the
care card. **Ref:** §3 / AC-3 / EDGE-2 / EDGE-3

### F-2 (advisory · contract) — Activity-read access after release is left ambiguous
EDGE-2 says a released child "drops off the dashboard" and access to sensitive data ends. The care-card
403-after-release is asserted, but the `GET .../child/:childId/activity` recent-entries endpoint's
behaviour once the child is released is not explicitly stated — the F-1 RLS clause implies it also 403s
(access ends with the assignment), which is the safe choice, but tech.md does not call it out and the
charter does not test it. **Suggested fix:** state and test that the activity-list endpoint applies the
same current-assignment scope (403 once released), so it cannot become a lingering read of sensitive
care history after the assignment ends. **Ref:** §4 / EDGE-2 / AC-3

## Verdict
pass: every AC and EDGE is addressed and charter-covered. The headline IDOR vector (§3 strict
assignment scoping) is genuinely defeated by two-layer enforcement that must agree — NestJS deriving the
caregiver id from the session JWT (never client input) plus Postgres RLS `nanuna_id = auth.uid() AND
status='in_care'` as the backstop — applied identically to the list, the direct child-fetch, and the
activity write, with a mandatory IDOR test (EDGE-3) on the direct-fetch path. AC-5 no-billing is enforced
structurally (separate caregiver app area) and by RLS denying the `nanuna` role any billing-table grant,
with an explicit RLS-denial test. EDGE-4 (one dashboard per child) correctly rests on the §M+3.3 partial
unique index from us_child_checkin_assign. `sensitivity: true` is correct — the asset is sensitive child
health data and the primary threat is IDOR/cross-caregiver leakage; the design self-flags
`security-required`. Spec Q-2 (activity-log entity) is resolved to a dedicated `custody_activity` table
with a mirrored AUDIT_LOG entry per §M+2. Two advisory notes (pin the activity RLS predicate; specify
activity-read scope after release); 0 blocking — advancing to dev.
