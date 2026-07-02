---
story_id: us_open_visit
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Open the single visit on arrival [layer=be]

The VISIT spine (§1/§6). Money-sensitive (`sensitivity: true`). The correctness
boundary is the §M+3.2 single-open-visit golden race, enforced at the DB by the
partial-unique index `visits_one_open_per_mother` — verified with real parallel
transactions, not mocks.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 open creates one row + audit + event | spec.md | `open-visit.test.ts::ac1_creates one open row ...` | integration | ✓ exists |
| AC-2 re-open reuses, no dup, no audit/event | spec.md | `open-visit.test.ts::ac2_second open returns the same row ...` | integration | ✓ exists |
| AC-2 reuse returns LIVE row (preserves total) | spec.md | `open-visit.test.ts::ac2_reuse returns the LIVE row ...` | integration | ✓ exists |
| AC-3 single-open enforced at DB (partial-unique) | spec.md | `open-visit-race.test.ts::race_N concurrent opens ...` | integration/concurrency | ✓ exists |
| AC-4 unknown / non-mother id rejected | spec.md | `open-visit.test.ts::ac4_opening for an unknown user id ...` / `ac4_opening for a non-mother ...` | integration | ✓ exists |
| AC-4 operator-only (RolesGuard binding) | spec.md | `identity/authz.guard.test.ts` (shared guard: mother/nanuna→403) + `visits-rls.test.ts::rls_a mother has NO insert policy` | unit + integration | ✓ covered |
| EDGE-1 concurrent opens = golden race | spec.md | `open-visit-race.test.ts` (3 tests: N=8, repeated rounds, 2-way loser) | integration/concurrency | ✓ exists |
| EDGE-2 prior settled/payment_pending → new open | spec.md | `open-visit.test.ts::edge2_a settled prior visit ...` / `edge2_a payment_pending prior visit ...` | integration | ✓ exists |
| EDGE-3 unknown / non-mother target | spec.md | (same as AC-4 tests) | integration | ✓ exists |
| EDGE-4 total_gel = 0 tetri at open | spec.md | `open-visit.test.ts::ac1_ ...` (asserts totalGel===0, integer bigint) | integration | ✓ exists |
| Typed contract (Zod OpenVisitRequest) | tech.md | `open-visit.test.ts::dto_ ...` (missing / non-uuid / valid) | unit | ✓ exists |
| Tenant scope — mother reads own visit (service) | tech.md/threat | `open-visit.test.ts::mother_own_read ...` (2 tests) | integration | ✓ exists |
| **Tenant scope — RLS cross-tenant read denied** | tech.md threat model | `visits-rls.test.ts` (5 tests) | integration/RLS | ✓ **verify-added** |
| Audit `visit.opened` on create only | tech.md | `open-visit.test.ts` (audit count asserts in AC-1/AC-2/race) | integration | ✓ exists |
| RISK-1 partial index ON CONFLICT infers | tech.md | `open-visit-race.test.ts` (reuse = created:false, never 500) | integration | ✓ exists |
| RISK-2 loser read-back sees committed winner | tech.md | `open-visit-race.test.ts::race_two ... loser resolves ...` | integration | ✓ exists |

## Gap Analysis

- **Filled:** `visits-rls.test.ts` — the RLS data-layer backstop for `public.visits`
  was missing. The threat model names "Mother reads/opens another mother's tab"
  (IDOR) as a med-impact vector mitigated by RLS `mother_id = auth.uid()`, and the
  migration 0009 ships the policies, but no test proved them. Every sibling tenant
  table (`children`, `services`) carries this backstop; visits (money) did not.
  Added 5 cases mirroring `profiles/children-rls.test.ts`: un-scoped SELECT returns
  only own row; by-id fetch of another mother's visit → 0 rows; cannot widen via
  `IN`; operator reads across mothers; a mother has no INSERT policy (defence in
  depth for AC-4).
- **Considered, not added:** a dedicated e2e HTTP test of the controller's
  `@Roles('reception_admin','admin')` 403 path. The RolesGuard is exhaustively
  tested at the identity layer (`authz.guard.test.ts` proves mother/nanuna → 403
  generically) and is a shared, declaratively-bound guard; a per-controller repeat
  would be redundant. The RLS insert-denial test additionally covers a mother being
  unable to open a visit at the data layer. Not a coverage gap.

## Code Review

Reviewed the diff (`billing.service.ts`, `billing.controller.ts`, `visits.ts`,
`0009_visits.sql`, DTOs, events) against `tech.md` (contract) and `spec.md` (ACs).

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance | none | DTOs match the Typed Contract Slot exactly (OpenVisitRequest / VisitDto / OpenVisitResponse / BillingVisitOpenedEvent). 201 on create, 200 on reuse via `res.status(created ? 201 : 200)`. |
| §M+3.2 golden race fidelity | none | `INSERT ... ON CONFLICT ... DO NOTHING RETURNING` targets the partial-unique index with the `WHERE status='open'` predicate (RISK-1 mitigated); DB is the single-open authority, no app check-then-insert (D-2). |
| Audit atomicity | none | `visit.opened` audit is written in the SAME transaction as the create, on genuine create only; reuse writes nothing (AC-2/D-3, §M+2). before=null, after=snapshot. |
| Event after commit | none (advisory) | Event published AFTER commit, only on create; publisher never throws so a publish failure cannot roll back a committed visit. Correct ordering. |
| Money model | none | `total_gel bigint NOT NULL DEFAULT 0 CHECK (>=0)`, integer tetri (§M+1/D-4); `mode:'number'` in Drizzle. No amount computed here. |
| opened_by from session | none | `operator.userId` used for `opened_by` and audit actor; never from the request body (§3). Body carries only `motherId`. |
| Mother validation | none | Validated inside the txn before insert; unknown / non-mother → `NotFoundException unknown_mother`, no write (AC-4/EDGE-3). |
| Tenancy / RLS | advisory (now covered by added test) | RLS policies present in 0009 (mother own-read, operator-read, no client write). Was untested; verify added `visits-rls.test.ts`. |
| `getOwnOpenVisit` scope | none | Scope is `operator.motherId` from the session, never a client id; non-mother → 403; no open → 404 (scoping-tenant-queries). |

No blocking findings. One advisory (missing RLS test) resolved by the added test.

## Acceptance-coverage gate (Phase 3c)

Every `AC-N` maps to at least one passing test; every `EDGE-N` maps to a passing
test. Gate: **PASS** — confirmed by the green suite run below.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass | 0 | `DB_POOL_MAX=8`, serialized full-suite runner. 26 test files / 195 tests passed in 240s. Typecheck clean. No EMAXCONNSESSION. Golden race (open-visit-race.test.ts, 3 tests) green; verify-added visits-rls.test.ts (5 tests) green. |

## Coverage Summary

- ACs covered: 4/4
- EDGEs covered: 4/4
- RISKs tested: 2/2 (RISK-1, RISK-2)
- Golden race: covered (real parallel transactions, N=8 + repeated rounds + 2-way)
- Tenant scope: service-level + RLS data-layer backstop (verify-added)
- Golden tests: all passing (suite run below)
