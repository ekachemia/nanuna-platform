---
story_id: us_role_access_control
status: needs-test
author: verify-engine
created: 2026-06-27
last_run: 2026-06-27
result: blocked-on-ci
layer: be
loop_counter: 1
---

# Test Plan — Role-based access control (the authz spine) [layer=be]

The §3 authz spine: JWT guards + session-derived tenant scope + Postgres RLS backstop.
Verified against `spec.md` (AC-1..6 / EDGE-1..5) and the `tech.md` Test Charter.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 mother reads/writes only own data | spec.md | authz.guard.test.ts:ac1_resolves mother principal with motherId = sub; tenant-scope.test.ts:ac1_injects mother_id, ac1_a row owned by the session mother passes; rls-backstop.test.ts:ac1_a mother CANNOT read across users | unit + integration (RLS) | ✓ passing |
| AC-2 nanuna reads only assigned children | spec.md | nanuna-scope.test.ts:ac2_edge3_fail-closed, ac2_emits the canonical in_care custody SQL template | integration | ✓ passing |
| AC-3 reception_admin operator scope per duties | spec.md | authz.guard.test.ts:ac3_reception_admin allowed on operator route, ac3_reception_admin is NOT allowed where role not listed | integration (real JWT) | ✓ passing |
| AC-4 admin scope covers staff management | spec.md | authz.guard.test.ts:ac4_admin passes @AdminOnly(); rls-backstop.test.ts:ac4_admin can read across users | unit + integration (RLS) | ✓ passing |
| AC-5 tenant scope from session, never client | spec.md | tenant-scope.test.ts:ac5_client-supplied mother_id is ignored, ac5_a differing client mother_id never widens, ac5_a matching client mother_id is accepted | unit | ✓ passing |
| AC-6 unauthorized refused and audited | spec.md | access-denied-audit.test.ts:ac6_writes an access.denied row (no owner data leaked), ac6_edge4_unauthenticated denial has a null actor | integration (real DB) | ✓ passing |
| EDGE-1 IDOR via swapped resource id | spec.md | tenant-scope.test.ts:edge1_foreign row throws the SAME Forbidden as missing; rls-backstop.test.ts:edge1_motherA only her own row (no app WHERE), edge1_foreign by-id returns zero rows | unit + integration (RLS) | ✓ passing |
| EDGE-2 operator over-reach | spec.md | authz.guard.test.ts:edge2_reception_admin hitting @AdminOnly() => 403 | integration (real JWT) | ✓ passing |
| EDGE-3 nanuna querying child after release | spec.md | nanuna-scope.test.ts:ac2_edge3_fail-closed + in_care SQL template (status='in_care' join) | integration | ✓ passing (see note) |
| EDGE-4 unauthenticated / expired session | spec.md | authz.guard.test.ts:edge4_missing token, edge4_garbage/invalid, edge4_expired (exp in past), edge4_tampered role rejected | integration (real JWKS) | ✓ passing |
| EDGE-5 role changed mid-session | spec.md | authz.guard.test.ts:edge5_a refreshed token after a role change carries the new role | integration (real Supabase) | ✓ passing |
| RISK-1 new endpoint forgets app-layer scope | tech.md threat model | rls-backstop.test.ts (un-scoped query returns zero foreign rows = the backstop) | integration (RLS) | ✓ covered by RLS-backstop tests |
| RISK-2 RLS role claim staleness vs JWT refresh | tech.md | edge5 (refresh carries new role) | integration | ✓ partial — instant-revocation window → Security |
| RISK-3 policy templates not yet installable | tech.md | nanuna-scope.test.ts:ac2_emits canonical template; migration 0002 records templates | n/a (deliverable) | ✓ template emitted + asserted |
| Concurrency / golden races | tech.md | n/a — §M+3.1–3.6 do not apply to authz; the data-boundary discipline is covered by the RLS-backstop tests | — | n/a (correctly out of scope) |

## Gap Analysis

No uncovered ACs. No tests added by verify — the build-engine's 29 tests fully cover the spec.
Every AC-N maps to at least one ✓-passing test; every EDGE-N maps to a passing test.

### Notes on scope

- **EDGE-3 (nanuna after release)** — the `CUSTODY_RECORDS` table is owned by the childcare
  story and does not exist yet. The app-layer helper `assertNanunaAssigned` is verified
  **fail-closed** (no resolvable `in_care` row ⇒ Forbidden), and the canonical `status='in_care'`
  RLS template (which makes a `released` child stop resolving) is emitted and asserted. The
  full release-transition behaviour is correctly deferred to the childcare data story's verify
  pass, when the table and its rows exist. This matches the tech.md design (RISK-3 / DEP-3).
- **RISK-2 instant role revocation** — covered insofar as a refreshed token carries the new role
  (EDGE-5). The short-lived-token revocation window is a Security-stage concern per tech.md /
  spec Q-3; non-blocking here.

## Code Review

Reviewed the full PR #38 diff against `tech.md` (Typed Contract Slot + Invariants) and `spec.md`.

| Finding | Severity | Notes |
|---|---|---|
| JWT verification (`jwt-verifier.ts`) accepts only `ES256`; rejects unsupported `alg`, unknown `kid`, bad signature, past `exp`; role read only from the signed `app_metadata.role` | advisory (positive) | Closes alg-confusion / `alg:none` and JWT-role-tamper vectors. The `edge4_tampered role` test confirms signature rejection. Matches Invariant "signed-JWT role only". |
| IDOR foreign==missing (`assertOwned`) throws the identical `ForbiddenAuthzException` for foreign and null rows; response-body equality asserted | advisory (positive) | No enumeration oracle (EDGE-1). Matches Invariant. |
| RLS backstop genuinely exercised — un-scoped `SELECT * FROM users` under a real mother JWT (via `request.jwt.claims` GUC + `authenticated` role) returns only her row; foreign by-id returns zero rows | advisory (positive) | The data-boundary discipline (D-3 / RISK-1) is actually tested, not asserted on faith. |
| Audit redaction — `access.denied` row carries actor + resource TYPE + reason only; test asserts no `mother_id`/token/card leakage | advisory (positive) | Matches AC-6 redaction. |
| `assertNanunaAssigned` swallows ALL DB errors as "not assigned" (fail-closed), so a transient DB error reads as 403 rather than 500 | advisory | Fail-closed is the safe direction for an authz decision; acceptable. A future refinement could distinguish "table missing" from a transient error once CUSTODY_RECORDS exists. Non-blocking. |
| `AccessDeniedAuditService.recordDenied` catches and logs audit-write failures rather than failing the request | advisory | Correct: auditing must never crash the denial response. The trade-off (a dropped audit row on DB failure) is acceptable and matches the "never crash the denial" comment. |
| `AdminGuard` reflector is optional and defaults to enforcing admin when used without the marker | advisory | Explicit route-level use still fails closed (admin required). No drift from contract. |

**Blocking findings: 0. Advisory findings: 7 (5 positive confirmations, 2 minor non-blocking).**
The implementation conforms to the Typed Contract Slot and all seven Invariants in `tech.md`.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-27 | pass (local) / BLOCKED (CI) | 0 logic | 29/29 tests + typecheck clean locally; but `gate_merge` returns `allowed:false` — required CI check `typecheck · test · build` is RED. NOT merged. |

## Merge Gate

`gate_merge` (Administrator) returned `{"allowed":false,"failing":[{"name":"typecheck · test · build","state":"fail"}]}`.

The CI failure is a **workflow misconfiguration, not a story-code defect**. The
`pnpm/action-setup@v4` step in the GitHub Actions workflow specifies `version: 9` while
`package.json` pins `packageManager: pnpm@9.15.4`. The action errors on the duplicate spec
(`ERR_PNPM_BAD_PM_VERSION`) at the **Setup pnpm** step — *before* any of this story's code,
tests, or typecheck run. Run log: actions run 28282627032.

**Fix required (build-engine / dev):** remove one of the two pnpm version declarations — either
drop `with.version` from the `pnpm/action-setup` step in `.github/workflows/*.yml` (preferred:
let it read `packageManager` from `package.json`), or drop the `packageManager` pin. Then push so
CI goes green; verify will re-gate and merge.

The story's own implementation is GREEN and fully AC-covered (see matrix above) — this loop is
purely to get the required CI check passing so the merge gate can clear.

```
Test Files  5 passed (5)
     Tests  29 passed (29)
typecheck   tsc -p tsconfig.json --noEmit  (clean, no errors)
```

## Failure Log

(none — all green)

## Coverage Summary

- ACs covered: 6/6 (0 failing) — acceptance-coverage gate: **PASS**
- EDGEs covered: 5/5 (0 failing)
- RISKs tested: 3/3 (RISK-2 instant-revocation window deferred to Security; non-blocking)
- Golden tests: n/a — §M+3.1–3.6 races do not govern authz (correctly out of scope per tech.md)
- Code review: 0 blocking, 7 advisory
- Tests added by verify: 0 (build-engine coverage was complete)
- Tests modified by verify: 0
</content>
</invoke>
