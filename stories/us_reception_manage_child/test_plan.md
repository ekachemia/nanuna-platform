---
story_id: us_reception_manage_child
status: ready-to-merge
author: verify-engine
created: 2026-06-29
last_run: 2026-06-29
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Reception manages a child profile at the desk [layer=be]

Backend verification of PR #53 (`feat/us_reception_manage_child`) on
`ekachemia/nanuna-platform`. Operator (desk) variant of create/edit/archive: a
`reception_admin`/`admin` manages a child on a confirmed target mother's behalf.
Differs from self-service only in **authorization** and **audit attribution**;
field rules / validation / redaction / soft-delete / in-care archive guard are
reused verbatim (AC-3, D-2). Frontend screens (Flat Screens) are out of scope for
this layer.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 reception creates on behalf; mother_id = target; audit actor = operator, redacted | spec.md / tech charter | reception-manage-child.test.ts:ac1_sets mother_id to the TARGET mother ...; ac1_an admin is also an authorized operator | integration | ✓ passing |
| AC-2 reception edits on behalf; audited as operator; before/after redacted | spec.md / tech charter | reception-manage-child.test.ts:ac2_edits a sensitive field ...; ac2_a no-op edit writes neither a row change nor an audit | integration | ✓ passing |
| AC-3 fields/optionality/sensitivity match self-service | spec.md / tech charter | reception-manage-child.test.ts:ac3_name + DOB required (blank merged name rejected); ac3_future/implausible DOB rejected; ac3_photo path outside target prefix rejected | integration | ✓ passing |
| AC-4 only operator roles may manage cross-mother | spec.md / tech charter | reception-manage-child.test.ts:ac4_a mother managing ANOTHER mother's child forbidden; ac4_a nanuna cannot create; ac4_a non-operator cannot edit or archive (+ no audit) | integration | ✓ passing |
| AC-5 archive on behalf follows soft-delete rules; actor = operator | spec.md / tech charter | reception-manage-child.test.ts:ac5_sets archived_at + child.archived actor=operator; ac5_re-archive idempotent (already_archived), no duplicate write/audit | integration | ✓ passing |
| EDGE-1 wrong/mis-attributed mother; confirmed target validated role='mother' | spec.md | reception-manage-child.test.ts:edge1_role NOT mother ⇒ mother_not_found no row; edge1_operator's OWN id can never become mother_id | integration | ✓ passing |
| EDGE-2 target mother account does not exist ⇒ mother_not_found, no row | spec.md / tech charter | reception-manage-child.test.ts:edge2_a motherId with no USERS account ⇒ mother_not_found, no child row | integration | ✓ passing |
| EDGE-3 concurrent mother+reception edits ⇒ last-write-wins, dual-actor audit | spec.md / tech charter | reception-manage-child.test.ts:edge3_two sequential edits by different actors leave TWO audit rows with distinct actors | integration | ✓ passing |
| EDGE-4 operator attribution not spoofable (no actorId field; actor = session) | spec.md / tech charter | reception-manage-child.test.ts:edge4_the audit actor is the session operator regardless of the target mother | integration | ✓ passing |
| EDGE-5 nanuna attempting to manage ⇒ rejected (reader, not writer) | spec.md / tech charter | reception-manage-child.test.ts:ac4_a nanuna cannot create ...; ac4_a non-operator cannot edit or archive | integration | ✓ passing |
| golden: desk archive ∥ check-in race (MANDATORY, non-skippable, D-6/AC-5) | tech charter / business_logic golden-races | reception-archive-checkin-race.test.ts:race_operator-archive ∥ check-in never both archived and in_care (interleaving A); race_repeated desk runs (5×) keep the invariant; race_check-in that wins first blocks archive with child_in_care | integration (real parallel txns) | ✓ golden (always runs) |
| carry-through: self-service archive ∥ check-in race | tech charter | archive-checkin-race.test.ts (3 tests) | integration | ✓ passing (pre-existing) |
| carry-through: operator-read RLS (reception_admin MAY read cross-mother; mother cannot) | tech / RLS | children-rls.test.ts:ac3_an operator (reception_admin) MAY read across mothers ...; ac3_motherA by-id fetch for motherB's child returns zero rows | integration | ✓ passing (pre-existing) |

## Gap Analysis

No gaps. Every AC-1..5 and EDGE-1..5 maps to at least one passing integration
test. The mandatory desk-path archive ∥ check-in golden race is present, uses
real parallel transactions, and covers both interleavings. No tests needed to be
added or modified by the verify engine — the build engine's coverage was complete.

- **Tests to add:** none.
- **Tests to update:** none.
- **Deferred with reason:**
  - RISK-1 (mis-attribution to the wrong *confirmed* mother) — not server-testable
    beyond the role='mother' validation (which IS tested, EDGE-1); residual risk is a
    UX confirm-gate concern and re-parenting (Q-1) is out of scope. Deferred per design.
  - RISK-2 (service-role bypass widens trust boundary) — exercised by the role-gate
    tests here (AC-4/EDGE-5) and to be exercised directly by the Security stage (story
    is `sensitivity: true`). No additional be test required.

## Notes on the in-care guard (forward-compatibility)

`public.custody_records` is owned by the childcare epic and does not exist in
migrations yet (through 0006). `hasOpenCustody` probes `to_regclass` and returns
false when the table is absent (no in_care child can exist), so production archive
proceeds. The mandatory race test stands up a **throwaway** `custody_records`
fixture table (dropped in `afterAll`) to exercise the guard's ACTIVE path and the
cooperating check-in lock — it does not create the real childcare migration. This
is the same forward-compatible pattern used by the self-service
`archive-checkin-race.test.ts`. When childcare ships the real table + its
cooperating `children FOR UPDATE` lock, the guard activates with no code change.

## Code Review (Phase 3b — diff of PR #53 vs tech.md contract)

| Finding | Severity | Detail |
|---|---|---|
| Contract conformance — `CreateChildOnBehalfRequest` | advisory (clean) | Matches the Typed Contract Slot: `CreateChildBase.extend({ motherId: uuid })`. The base-extraction deviation (extract `CreateChildBase` object so `.extend` works — a `ZodEffects` cannot be extended) **preserves DOB validation** by re-applying `.refine(isPlausibleDob)` to the extended schema. Confirmed by child-dto + new edge tests. No drift. |
| Operator authz gate | advisory (clean) | Controller: `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles('reception_admin','admin')` (primary boundary). Service: `assertOperator()` defence-in-depth, fails closed. A mother/nanuna ⇒ 403, no read/write (AC-4, EDGE-5). Addresses critic F-2's request for a service-layer backstop. |
| Confirmed-target-mother guard | advisory (clean) | `assertTargetMother` reads `public.users`, requires `role === 'mother'`, else `409 mother_not_found` (pins critic F-4). Validated BEFORE the transaction ⇒ no CHILDREN row / no audit on failure (tested). Operator's own id can never become `mother_id` (tested). |
| Audit attribution | advisory (clean) | `actorUserId = operator.userId` on create/update/archive; no `actorId` body field anywhere (EDGE-4). Snapshot carries target `motherId`. Sensitive fields redacted via `redactChildForAudit`/`diffChildForAudit` (tested — values never appear in trail). |
| Archive cooperating-lock guard | advisory (clean) | Reuses the corrected guard verbatim: `SELECT ... FOR UPDATE` → idempotent re-archive → `hasOpenCustody` under the lock → set `archived_at`. Same shared `children` row lock as check-in. Golden-race fidelity matches D-6 — verified by the mandatory race test. |
| Shared-route dispatch (critic F-3) | advisory (resolved) | F-3's concern is **mooted**: the operator path is a SEPARATE route `POST /v1/profiles/reception/children`, not the shared self-service `POST /v1/profiles/children`. No role-branch ambiguity exists. |

**Blocking findings: 0. Advisory findings: 0 outstanding** (all review points clean / resolved).
No product code was modified by the verify engine.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | `pnpm --filter @nanuna/api test`: 21 files, 149 tests, all passing (212s). `pnpm --filter @nanuna/api run typecheck`: clean. No pre-existing test regressed. |

## Failure Log

_None._ Full suite green on the first verify run.

## Coverage Summary

- ACs covered: 5/5 (0 failing) — acceptance-coverage gate: PASS
- EDGEs covered: 5/5 (0 failing)
- RISKs tested: 0/2 directly (RISK-1 deferred — UX/re-parenting out of scope; RISK-2 deferred to Security stage — role gate exercised here)
- Golden tests: desk archive ∥ check-in (3 tests) + carry-through self-service race (3 tests) — all passing
- Code review: 0 blocking, 0 advisory outstanding
- Typecheck: clean
</content>
</invoke>
