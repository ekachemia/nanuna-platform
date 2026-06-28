---
story_id: us_create_child_profile
status: ready-to-merge
author: verify-engine
created: 2026-06-28
last_run: 2026-06-28
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Create a child profile [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 required fields succeed | spec.md | test/profiles/create-child.test.ts:ac1_creates a row with mother_id from the session… | integration | ✓ exists |
| AC-1 redaction in audit | spec.md | test/profiles/child-dto.test.ts:ac1_null sensitive fields stay null | unit | ✓ exists |
| AC-2 optional sensitive captured + redacted | spec.md | test/profiles/create-child.test.ts:ac2_stores all optional fields and REDACTS… | integration | ✓ exists |
| AC-2 redaction (pure) | spec.md | test/profiles/child-dto.test.ts:ac2_collapses allergies/medical_notes/photo_url… | unit | ✓ exists |
| AC-3 owned/scoped to mother | spec.md | test/profiles/create-child.test.ts:ac3_motherB never sees motherA's children | integration | ✓ exists |
| AC-3 RLS backstop (un-scoped read) | spec.md | test/profiles/children-rls.test.ts:ac3_motherA un-scoped SELECT * returns ONLY her own child | integration (RLS) | ✓ exists |
| AC-3 RLS by-id IDOR denied | spec.md | test/profiles/children-rls.test.ts:ac3_motherA by-id fetch for motherB's child returns zero rows | integration (RLS) | ✓ exists |
| AC-3 operator read policy | spec.md | test/profiles/children-rls.test.ts:ac3_an operator (reception_admin) MAY read across mothers | integration (RLS) | ✓ exists |
| AC-4 name + DOB required/validated | spec.md | test/profiles/child-dto.test.ts:ac4_rejects a blank/whitespace-only name / ac4_rejects a future dateOfBirth | unit | ✓ exists |
| AC-4 DB CHECK backstop (future DOB) | spec.md | test/profiles/create-child.test.ts:ac4_a future dateOfBirth is rejected by the DB CHECK (no row) | integration | ✓ exists |
| AC-5 multiple children | spec.md | test/profiles/create-child.test.ts:ac5_a mother can create multiple children… | integration | ✓ exists |
| EDGE-1 future/implausible DOB | spec.md | test/profiles/child-dto.test.ts:ac4_today passes / tomorrow rejected / exactly 18y / one day past 18y | unit (boundary) | ✓ exists |
| EDGE-2 two children same name | spec.md | test/profiles/create-child.test.ts:ac5_…two with the SAME name (disambiguated by id) | integration | ✓ exists |
| EDGE-3 photo upload fails → row still created | spec.md | (covered by AC-1: photo omitted ⇒ row created, photoUrl null) | integration | ✓ exists (two-step client upload is fe scope) |
| EDGE-4 oversized free-text | spec.md | test/profiles/child-dto.test.ts:edge4_free-text at exactly 2000 chars passes; 2001 rejected | unit (boundary) | ✓ exists |
| EDGE-5 no sensitive leak into audit | spec.md | test/profiles/create-child.test.ts:ac2_… (audit `after` scan) + child-dto:ac2_ (raw values never present) | integration + unit | ✓ exists |
| Tenancy: forged mother_id insert | tech.md threat model | test/profiles/children-rls.test.ts:ac1_RLS WITH CHECK blocks a mother inserting a child owned by ANOTHER mother | integration (RLS) | ✓ exists |
| Tenancy: photo path outside own prefix | tech.md test charter | test/profiles/create-child.test.ts:rejects a photoUrl that points outside the caller's own prefix | integration | ✓ exists |
| §3: non-mother principal forbidden | tech.md invariants | test/profiles/create-child.test.ts:a staff principal (no tenant root) cannot create a child | integration | ✓ exists |
| RISK-1 photo orphan sweep | tech.md | (none) | — | ⚠ deferred — post-v1 housekeeping (non-blocking, stated in tech.md) |
| RISK-2 DOB bound product guess | tech.md | covered indirectly by EDGE-1 boundary tests | unit | ✓ (constant exercised; product confirmation flagged) |
| No §M+3 golden race | tech.md D-3 | (none — deliberate) | — | n/a — no contended unique/sequence/shared resource (name non-unique, children unbounded). Confirmed by design-critic. |

## Gap Analysis

No gaps. Every spec AC (1–5) and every EDGE (1–5) maps to at least one passing test.
The build engine's test suite already covered the full charter; the verify engine
added no new tests (all coverage present and correct).

- Tests to add: none.
- Tests to update: none.
- Deferred with reason:
  - RISK-1 (photo orphan sweep) — post-v1 housekeeping, non-blocking per tech.md.
  - No concurrency/golden-race test — deliberate per tech.md D-3 and confirmed by the
    design critic; create contends no unique/sequence/shared resource (`writing-concurrency-tests`
    sub-skill considered and found not-applicable for this story).

## Code Review

Reviewed `gh pr diff 48` against tech.md (contract) and spec.md (ACs).

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance — DTO, ChildResponse, redactChildForAudit match the Typed Contract Slot exactly (names, types, FREE_TEXT_MAX=2000, NAME_MAX=200, MAX_AGE_YEARS=18) | advisory (none) | No drift. |
| `mother_id` session-derived via `TenantScopeService.tenantFilter(principal)`; `CreateChildRequest` has no `motherId` field — body cannot forge ownership (§3, D-2) | pass | — |
| Audit redaction — `allergies`/`medical_notes`/`photo_url` collapsed to `{set:true}` markers; raw values asserted absent in audit `after` | pass | EDGE-5 / §M+2 enforced. |
| Insert + audit in one `db.transaction` — audit failure rolls back the create | pass | invariant honoured. |
| RLS `WITH CHECK (mother_id = auth.uid())` on ALL ops; forged-insert denial proven by test | pass | data-boundary backstop. |
| Storage path-scoping — app-side `assertOwnPhotoPath` (first segment === motherId) agrees with Storage RLS `(storage.foldername(name))[1] = auth.uid()::text` (first path segment) | pass | app check and RLS use the same boundary (resolves design-critic F-2 concern for the be layer). |
| No sensitive child data written to logs (no console of raw fields; only redacted audit) | pass | — |
| Shared route for self-service vs operator-on-behalf (us_reception_manage_child) | advisory | Design-critic F-1. Operator path is OOS here; dispatch rule to be reconciled when that story lands. Non-blocking. |
| `special_needs` not redacted (§4 vs §M discrepancy) | advisory | Design-critic F-3. Design is faithful to the locked spec (AC-2 redacts only the three §M-marked fields). Flagged upstream; non-blocking. |

**Blocking findings: 0. Advisory findings: 2 (both inherited from the design review, both out-of-scope for the be layer of this story).**

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-28 | pass | 0 | `pnpm --filter @nanuna/api test` — 101 passed (15 files). `pnpm --filter @nanuna/api run typecheck` — clean. Story tests: create-child (8), child-dto (11), children-rls (5) = 24, all green. |

## Failure Log

None.

## Coverage Summary

- ACs covered: 5/5 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered: 5/5 (all passing)
- RISKs tested: 1/2 (RISK-1 deferred — post-v1 orphan sweep; RISK-2 exercised via EDGE-1 bounds)
- Golden tests: n/a — no §M+3 golden race applies to this story (deliberate, confirmed by design critic)
- Typecheck: clean
</content>
</invoke>
