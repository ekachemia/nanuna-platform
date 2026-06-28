---
story_id: us_edit_child_profile
status: needs-test
author: verify-engine
created: 2026-06-29
last_run: 2026-06-29
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Edit or archive a child profile [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 edit any field | spec.md | test/profiles/edit-child.test.ts:ac1_edits multiple fields … updated_at bumped | integration | ✓ passing |
| AC-1 invalid merge → no write | spec.md | test/profiles/edit-child.test.ts:ac1_an invalid merged result (future DOB) … NO write | integration | ✓ passing |
| AC-1 DTO validation classes | spec.md | test/profiles/edit-child-dto.test.ts:UpdateChildRequest validation (6 cases) | unit | ✓ passing |
| AC-2 sensitive edit audited before/after, redacted | spec.md | test/profiles/edit-child.test.ts:ac2_editing allergies … redaction; raw value never in trail | integration | ✓ passing |
| AC-2 medical_notes + photo redacted | spec.md | test/profiles/edit-child.test.ts:ac2_editing medical_notes + photo … path never leaks | integration | ✓ passing |
| AC-2 redaction contract (pure) | spec.md | test/profiles/edit-child-dto.test.ts:diffChildForAudit sensitive marker / photo path | unit | ✓ passing |
| AC-3 archive = soft-delete, row retained, audit | spec.md | test/profiles/archive-child.test.ts:ac3_sets archived_at, does NOT delete, child.archived | integration | ✓ passing |
| AC-4 archived hidden from active list, retrievable by id | spec.md | test/profiles/archive-child.test.ts:ac4_absent from listChildren but retrievable | integration | ✓ passing |
| AC-5 archive blocked while in_care (fwd-compat guard) | spec.md | test/profiles/archive-child.test.ts:ac5_custody_records ABSENT ⇒ archive proceeds + race tests below | integration | ✓ passing |
| EDGE-1 edit non-owned child → reject, no write/disclosure | spec.md | test/profiles/edit-child.test.ts:edge1_editing another mother's child rejected … | integration | ✓ passing |
| EDGE-1 archive non-owned child → reject, no archived_at | spec.md | test/profiles/archive-child.test.ts:edge1_archiving another mother's child rejected | integration | ✓ passing |
| EDGE-1 photoUrl outside own prefix rejected | spec.md | test/profiles/edit-child.test.ts:edge1_a photoUrl outside the caller's own prefix rejected | integration | ✓ passing |
| EDGE-2 re-archive idempotent | spec.md | test/profiles/archive-child.test.ts:edge2_already_archived, no 2nd write, no dup audit | integration | ✓ passing |
| EDGE-3 non-sensitive-only edit still audits | spec.md | test/profiles/edit-child.test.ts:edge3_preferences-only writes child.updated; edit-child-dto verbatim | integration+unit | ✓ passing |
| EDGE-4 clearing a sensitive field is audited (not no-op) | spec.md | test/profiles/edit-child.test.ts:edge4_blanking allergies (null) audited; edit-child-dto before{set}→after null | integration+unit | ✓ passing |
| EDGE-5 restore an archived profile | spec.md | (none) | — | ⚠ out of scope — Q-2/D-4: no self-serve restore endpoint in v1; nothing to test |
| no-op PATCH writes nothing | tech.md test charter | test/profiles/edit-child.test.ts:noop_no row write and no audit; edit-child-dto empty diff | integration+unit | ✓ passing |
| NFR-2 / golden: archive ∥ check-in race | tech.md test charter (MANDATORY) | test/profiles/archive-checkin-race.test.ts (3 tests, real parallel txns) | concurrency | ✓ passing |
| forward-compat: custody_records ABSENT (to_regclass) | tech.md DEP-2/RISK-2 | test/profiles/archive-child.test.ts:beforeAll asserts to_regclass null + ac5_ | integration | ✓ passing |
| golden: children RLS cross-tenant backstop | business_logic §3 | test/profiles/children-rls.test.ts (5 tests) | integration | ✓ passing (pre-existing, still green) |

## Gap Analysis

- No new tests were required: the build engine's suite already covers every AC and EDGE plus the
  mandatory golden race and forward-compat guard. Each AC maps to at least one passing test.
- EDGE-5 (self-serve restore) is explicitly out of scope per spec D-3 / tech.md D-4 / Q-2 — no
  endpoint exists, so there is no behavior to verify. Not a coverage gap.

## Code Review

Reviewed `gh pr diff 50` against tech.md (contract) and spec.md (ACs).

- **Tenant scoping** — `advisory/clean`. `updateChild` and `archiveChild` derive `motherId` from
  `tenantScope.tenantFilter(principal)` (session-only; `tenant-scope.ts` never reads a client value)
  and scope every read/write with `WHERE id = :child AND mother_id = :motherId`. RLS on
  `public.children` is the backstop (children-rls.test.ts green). Matches Invariant "edit/archive only
  on a child owned by auth.uid()".
- **No enumeration oracle (EDGE-1)** — `clean`. A non-owned/missing row throws `NotFoundException`
  inside the owner-scoped query; foreign and absent rows are indistinguishable. No leakage.
- **Audit redaction (AC-2, §M+2)** — `clean`. `diffChildForAudit` records only changed fields;
  sensitive fields (`allergies`, `medicalNotes`, `photoUrl`) collapse to `{ set: true }` / `null`
  presence markers — raw health values and photo paths never enter before/after. Asserted both at the
  pure-function level and against the live audit_log row (redaction scan for `peanuts`/`asthma`/photo
  paths). Clearing a sensitive value is `{set:true} → null` (EDGE-4), a real audited change.
- **Soft-delete semantics (AC-3, D-1)** — `clean`. Archive sets `archived_at`/`updated_at` only; never
  a physical delete. Row remains; `child.archived` audit written with actor = mother.
- **Forward-compat `to_regclass` guard (DEP-2/RISK-2)** — `clean and correct`. `hasOpenCustody` issues
  a **separate** `SELECT to_regclass('public.custody_records')` statement first and returns `false`
  when absent; the `EXISTS` naming `public.custody_records` is only issued when the table is present —
  necessary because Postgres resolves relations at parse time, so a single combined statement would
  fail to parse with the table absent. The table-absent path is exercised by archive-child.test.ts
  (beforeAll asserts `to_regclass` is null); the table-present active path is exercised by the race
  test's throwaway fixture. Both run inside the caller's transaction under the `children` FOR UPDATE
  lock.
- **Archive ∥ check-in cooperating-lock contract (D-5/NFR-2)** — `clean (forward dependency noted)`.
  Archive takes `SELECT … FROM children WHERE id=:child AND mother_id=:m FOR UPDATE`, asserts no
  `in_care` record under the lock, then sets `archived_at`. This is correct **only** because the
  childcare check-in path (`us_child_checkin_assign`, not yet built) is contractually required to take
  `FOR UPDATE` on the **same** `children` row and assert `archived_at IS NULL` before inserting. The
  race fixture simulates exactly that cooperating protocol and proves exactly-one-wins under real
  parallel transactions and both interleavings. RISK-2 stands: in production the guarantee holds only
  once childcare ships its cooperating lock — a documented build-order item, not a defect in this PR.
- **Verdict: no blocking findings.** Advisory only. The cooperating-lock dependency is a known,
  documented forward dependency (RISK-2/DEP-4), correctly scoped out of this story.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | 19 files / 129 tests green; typecheck clean. Suite ~132s sequential. |

## Failure Log

(none)

## Coverage Summary

- ACs covered: 5/5 (all passing)
- EDGEs covered: 4/4 testable (EDGE-5 out of scope — no restore endpoint in v1)
- Golden / concurrency: archive ∥ check-in race PASSING (mandatory, real parallel txns, both
  interleavings); children RLS cross-tenant backstop PASSING
- Code review: 0 blocking, 0 advisory-with-action (cooperating-lock is a documented forward dep)
- Typecheck: clean
- Acceptance-coverage gate: PASS
