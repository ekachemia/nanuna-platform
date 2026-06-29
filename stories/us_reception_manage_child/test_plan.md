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

---

# Test Plan — Reception manages a child profile at the desk [layer=fe]

Frontend verification of PR #54 (`feat/fe_us_reception_manage_child`) on
`ekachemia/nanuna-platform`, bound to the merged backend reception surface (PR #53,
merged 2026-06-29). The desk console UI (`/console/children`, role
`reception_admin`/`admin`) lets an operator confirm a target mother, then create /
edit / archive her child on her behalf. Server-only enforcement (operator authz,
audit attribution, redaction, archive ∥ check-in race) is verified in the **be**
lane; this lane verifies the **UI behaviour**: confirm-target-mother gate, on-behalf
attribution indicator, required + sensitive form fields, the 403 UI gate, and the
no-sensitive-data-leak constraints.

## Coverage Matrix (fe)

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 reception creates on behalf; confirmed motherId sent; no actorId; success shown | spec.md / ux.md | reception_children.spec.ts:ac1_create_on_behalf_sends_motherId_and_shows_confirmation; reception_client.test.ts: buildCreateOnBehalfBody (motherId trimmed, no actorId) + submitCreateOnBehalf maps 201 | e2e + unit | ✓ passing |
| AC-2 reception edits on behalf (PATCH reception route) | spec.md / ux.md | reception_client.test.ts: submitUpdateOnBehalf PATCHes /reception/children/:id, maps 200→updated | unit | ✓ passing |
| AC-3 fields/optionality/sensitivity match self-service | spec.md / ux.md | reception_children.spec.ts:ac3_form_offers_required_and_sensitive_fields; reception_client.test.ts: AC-3 reuses validateAddChild verbatim | e2e + unit | ✓ passing |
| AC-4 only operator may reach desk path (UI gate) | spec.md / ux.md | reception_children.spec.ts:ac4_non_operator_403_redirects_to_403_and_never_paints_data | e2e | ✓ passing |
| AC-5 archive on behalf: confirm, in-care block, idempotent already-archived | spec.md / ux.md | reception_children.spec.ts:ac5_archive_confirmation_then_archived; ac5_in_care_archive_is_blocked; reception_client.test.ts: submitArchiveOnBehalf maps archived / child_in_care / already_archived | e2e + unit | ✓ passing |
| EDGE-1 confirm-target-mother before any write (mis-attribution mitigation) | spec.md / ux.md | reception_children.spec.ts:edge1_requires_confirming_a_mother_before_managing; reception_client.test.ts: validateMotherId required/invalid/valid | e2e + unit | ✓ passing |
| EDGE-2 target mother account missing ⇒ mother_not_found inline, stays on form | spec.md / ux.md | reception_children.spec.ts:edge2_mother_not_found_shows_inline_notice_and_stays_on_form; reception_client.test.ts: submitCreateOnBehalf maps 409 mother_not_found | e2e + unit | ✓ passing |
| EDGE-4 operator attribution not spoofable (no actorId field; session-derived) | spec.md / ux.md | reception_children.spec.ts (asserts `'actorId' in body === false`); reception_client.test.ts: never carries actorId/actor_user_id | e2e + unit | ✓ passing |
| EDGE-5 nanuna/non-operator reaching desk ⇒ rejected (same UI gate as AC-4) | spec.md / ux.md | reception_children.spec.ts:ac4_non_operator_403_redirects_to_403... | e2e | ✓ passing |
| D-1 on-behalf attribution indicator persistent | ux.md / spec.md | reception_children.spec.ts:attribution_indicator_is_visible_on_load | e2e | ✓ passing |
| §M+2 sensitive data never in URL / title / log | spec.md / ux.md / tech | reception_children.spec.ts:sensitive_data_is_never_placed_in_the_url_or_title | e2e | ✓ passing |
| no regression: self-service children flow (parseChildResponse extraction) | tech / reuse | children_client.test.ts (24) + edit_child_client.test.ts (21) + children_edit.spec.ts (all) | unit + e2e | ✓ passing (pre-existing, unaffected) |

## Gap Analysis (fe)

No gaps. Every FE-relevant AC-1..5 and EDGE-1/2/4/5 maps to at least one passing
test; D-1 (attribution) and the §M+2 no-leak constraint each have a dedicated e2e.
Server-only items are **correctly out of this lane**:

- **EDGE-3 (concurrent mother+reception edit), the archive ∥ check-in golden race,
  audit before/after + redaction, and the RolesGuard/service-role authz boundary**
  are server-enforced and verified in the **be** lane (PR #53 test_plan above) — the
  FE only routes statuses and gates the UI. Not re-tested here by design.

- **Tests to add:** none. The build engine's FE coverage was complete; no gaps to
  fill, no tests to update.
- **Deferred with reason:**
  - RISK-1 (operator confirms the *wrong* valid mother) — the UI mitigation (explicit
    confirm-before-act gate + persistent on-behalf chip) is present and tested
    (EDGE-1); residual mis-confirmation is a human/UX concern and re-parenting (Q-1)
    is out of scope. Deferred per design.
  - RISK-2 (service-role bypass / authz boundary) — server concern; the FE 403 UI
    gate is tested (AC-4/EDGE-5); the real boundary is exercised in be + Security.

## Notes on the reception UI surface (forward-compatibility)

The reception desk has **no mother-search and no child-list GET** (NFR-2: the write
contract requires only the already-confirmed `motherId`; the backend does not search).
The operator confirms a mother by id and loads a child by id; the edit-load uses a
no-op PATCH `{}` to resolve the managed row (a 404 surfaces neutral not_found —
EDGE-1, no disclosure). When a richer search/list lands (UX-Q1 deferred), the binding
in `lib/profiles/reception.ts` is unchanged. The `parseChildResponse` helper is a
**net-new** shared export in `lib/profiles/children.ts` consumed **only** by
`reception.ts`; the self-service create path was not rerouted through it, so the
self-service children flow is unaffected (verified: 24+21 self-service unit tests +
self-service e2e all green).

## Code Review (Phase 3b — diff of PR #54 vs tech.md contract + fe gates)

| Finding | Severity | Detail |
|---|---|---|
| Contract binding to reception surface | advisory (clean) | `lib/profiles/reception.ts` binds POST `/v1/profiles/reception/children`, PATCH `:id`, POST `:id/archive` — matches the merged be reception surface (separate from self-service `/v1/profiles/children`, mooting critic F-3). Status mapping (201/409/400/404/200-body) is faithful. |
| Confirmed-target-mother gate (EDGE-1, D-4) | advisory (clean) | `validateMotherId` (required + uuid) gates `confirmMother`; Add/Edit/Archive unreachable until confirmed; persistent selected-mother header + change-mother. Tested e2e + unit. |
| On-behalf attribution indicator (D-1, §M+2) | advisory (clean) | Persistent `AttributionChip` (`role=note`, text + icon, never colour alone); no `actorId` input anywhere; the audit actor is server-derived (EDGE-4). |
| Audit-actor non-spoofability (EDGE-4) | advisory (clean) | No `actorId`/`actor_user_id` field in any request body — asserted by both the e2e (`'actorId' in body === false`) and unit tests. |
| No sensitive-data leak (§M+2) | advisory (clean) | Sensitive health values never placed in URL, page title, or toast; routing is by id only; only a Storage object PATH is sent. Dedicated e2e asserts URL/title exclude a sensitive value. |
| Required UI states | advisory (clean) | select-mother, submitting (`aria-busy`), created/saved success, mother_not_found, edit-load not_found, archive-confirm, archive-done, in-care blocked, already-archived, error — all reachable; loading + error + empty/neutral states covered. |
| i18n (ka + en) | advisory (clean) | All 37 reception.* keys present in **both** locale blocks (verified each appears exactly twice); every rendered string via `t()`; no hardcoded UI literals. |
| a11y | advisory (clean) | Labelled inputs (`htmlFor`), `aria-invalid`/`aria-describedby` on errors, `role=alert`/`status`/`dialog`/`note`, `aria-busy` on pending buttons, `aria-live="polite"` on success — interactive elements have role + accessible name. |
| Tokens-only styling | advisory (clean) | All inline styles use `var(--space-*/--color-*/--radius-*)` design tokens; no raw hex/px-magic colours. |
| `parseChildResponse` extraction (regression check) | advisory (clean) | Net-new shared helper in `children.ts`; consumed only by `reception.ts`. Self-service create path NOT rerouted through it — no self-service regression (self-service unit + e2e green). |

**Blocking findings: 0. Advisory findings: 0 outstanding** (all review points clean /
resolved). No product code was modified by the verify engine.

## Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | `pnpm --filter @nanuna/web run typecheck`: clean. `run build`: clean (`/console/children` compiled). `run test` (vitest): 11 files, 133 tests passing (incl. 15 new reception_client). `run e2e` (playwright): 89 tests passing (incl. 8 new reception_children). No pre-existing test regressed. |

## Failure Log (fe)

_None._ Full FE suite green on the first verify run.

## Coverage Summary (fe)

- ACs covered: 5/5 (0 failing) — acceptance-coverage gate: PASS
- EDGEs covered (FE-relevant): EDGE-1/2/4/5 covered; EDGE-3 is server-enforced (be lane), correctly out of this lane
- RISKs tested: RISK-1 UI mitigation tested (EDGE-1 confirm gate); RISK-2 FE 403 gate tested, boundary in be + Security
- D-1 attribution indicator: covered (dedicated e2e)
- §M+2 no-sensitive-leak: covered (dedicated e2e)
- Code review: 0 blocking, 0 advisory outstanding
- Typecheck: clean; Build: clean
- Sensitivity: `true` → on green, frontend PR merge DEFERRED to the Security stage (advance test→security)
