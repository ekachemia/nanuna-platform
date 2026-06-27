---
story_id: us_role_access_control
status: clean
author: security-agent
created: 2026-06-27
loop_counter: 0
triggered_by: "auth change / IDOR / cross-tenant — the §3 authz spine (tech.md sensitivity: true)"
---

# Security Review — Role-based access control (the authz spine)

## Scope

Reviewed under authorized realms: **Auth** (JWT verification, session expiry),
**Tenancy / RLS** (cross-tenant isolation, IDOR, RLS backstop), **PII / KYC** (sensitive
child/health data exposure via cross-tenant access), **Admin** (privilege escalation, role
gating). Environment: **local test process against the live Nanuna dev Supabase project**
(DB + Auth) defined in `services/api/.env` — never production.

Surface exercised:
- `services/api/src/modules/identity/auth/*` (JwtVerifier, JwtAuthGuard, RolesGuard,
  AdminGuard, TenantScopeService, AccessDeniedAuditService, AuthzAuditFilter)
- `supabase/migrations/0002_authz_rls.sql` (`public.app_role()`, `public.users` RLS matrix)
  on top of `0001_init_identity.sql` (own-row RLS).
- The build-engine authz suite (29 tests) re-run against live DB+auth, plus 7 net-new
  adversarial probes written for this review (token forgery + direct RLS-bypass attempts).

Test users were minted via the Supabase admin API and **all deleted in teardown**
(verified: 0 leftover `rbac_%@example.test` users in `public.users`). No real production
data was touched; all DB probes ran in rolled-back transactions.

## Findings

No confirmed (exploitable) findings. Every threat-model vector was driven and held.

### Finding SEC-1 — Tooling: `dotenv` is an undeclared (transitive-only) dependency of `@nanuna/api`

**Severity:** info (build/tooling, not a security vulnerability)

**Location:** `services/api/package.json` (missing `dotenv` dep) / `services/api/test/setup.ts`
(`import 'dotenv/config'`)

**Description:** `pnpm --filter @nanuna/api test` fails at setup with `Failed to load url
dotenv/config` because `dotenv` is not declared as a dependency of the api package and is not
resolvable from it under strict pnpm. This is a local install/tooling gap, not an exploitable
condition; it does not affect runtime authz behaviour. I ran the suite via an out-of-tree
env-loading shim and all tests pass. CI on PR #39 is reported green (CI presumably injects
env differently). Noted for the build engine — not a blocker for this security review.

**Recommendation:** Add `dotenv` to `services/api` devDependencies (build-engine task; the
Security agent does not edit product code).

**Status:** accepted (out of security scope; non-exploitable tooling note)

### RISK-2 (from tech.md) — Instant-revocation window on role change

**Severity:** low (accepted residual risk)

**Location:** JWT-based role re-evaluation (`jwt-verifier.ts`, RLS `public.app_role()`)

**Description:** Role is read from the signed JWT each request (EDGE-5). Between a role
change (`us_staff_accounts` updates `app_metadata.role`) and the next token refresh, the old
role persists for the access-token lifetime. EDGE-5 was confirmed working — a refreshed token
after a role change carries the new role at both the guard layer and the RLS layer. The
residual window is the documented, design-accepted RISK-2 (D-5), mitigated by short access-token
lifetime. No instant-revocation requirement was stated for v1, so this is **understood and
acceptable**, not a finding requiring a fix.

**Recommendation:** If a future story requires instant revocation, force re-auth on role
change (tech.md D-5 / UX Q-1). No action required now.

**Status:** accepted

---

## Controls Verified

| Control (tech.md § Controls required) | Verified | Notes |
|---|---|---|
| Two-layer enforcement: NestJS guards + Postgres RLS, same matrix (D-3) | yes | Guard tests (13) + RLS-backstop tests (5) both green; un-scoped `SELECT * FROM users` returns only the caller's own row. |
| Session-derived tenant scope only; client-supplied id never widens access | yes | `tenantFilter`/`resolveScope` ignore a client `mother_id`; `assertClientScopeNotWidened` rejects a differing id (AC-5). |
| 401-before-authz; no permissive default; signed-JWT role only | yes | Missing/garbage/expired token ⇒ `SessionExpiredException` (401) before any role/tenant check (EDGE-4). Role read only from signed `app_metadata`. |
| Identical missing/forbidden responses (anti-enumeration) | yes | `assertOwned` throws the same `ForbiddenAuthzException` for foreign vs missing (identical `getResponse()`). At DB layer, foreign-id read and random-uuid read both return 0 rows — no oracle. |
| Centralized denial auditing (`access.denied`, no leaked owner data) | yes | `AccessDeniedAuditService` writes `{action:'access.denied', entity:<type>, after:{reason}}`; audit blob contains no `mother_id`/token/card/password. |
| RLS enabled on tenant-owned tables (templates for owning stories) | partial (by design) | Installed + tested on `public.users`. CHILDREN/VISITS/etc. don't exist yet; canonical templates are recorded for owning stories to attach on table creation (tech.md RISK-3). Each data story's verify must check RLS-on. |
| JWT algorithm pinned (no alg-confusion / none) | yes (probe) | `alg:none`→rejected (`unsupported alg`); `alg:HS256` (alg-confusion)→rejected; ES256 token with tampered role→`bad signature`. |
| Privilege escalation via tampered JWT role | yes (probe) | Role only from the signature-verified `app_metadata.role`; tampered payload fails verification. |
| Direct RLS write bypass (cross-tenant UPDATE/INSERT) | yes (probe) | motherA cannot UPDATE motherB's row (0 rows affected, USING hides it); cannot INSERT a motherB-owned row (WITH CHECK / PK blocks it). |
| Operator over-reach (reception_admin → @AdminOnly) | yes | `AdminGuard` 403s reception_admin/nanuna/mother; only admin passes (EDGE-2/AC-4). |
| Nanuna care scope fail-closed (AC-2/EDGE-3) | yes | `assertNanunaAssigned` denies when no `in_care` custody row resolves (fails closed; table not yet present). |

## Residual Risk

- **RISK-2 (accepted):** Short-lived stale role between change and next token refresh. Mitigated
  by short token lifetime; no instant-revocation requirement in v1. EDGE-5 re-evaluation verified.
- **RISK-1 / RISK-3 (carried, by design):** A future endpoint running under the service-role key
  bypasses RLS, and data-owning stories must attach the RLS templates when they create CHILDREN/
  VISITS/etc. Mitigated by the two-layer design + the "owning story attaches RLS + verify checks
  RLS-on" rule. These are forward-looking obligations on later stories, not exploitable conditions
  in this story's delivered surface (`public.users` is fully covered and tested).
- **SEC-1 (tooling):** undeclared `dotenv` dep — non-exploitable; build-engine cleanup.

## Decisions Log

- 2026-06-27 — Round 0. Sensitivity confirmed `true`; Threat Model parsed (9 vectors).
  Re-ran build-engine authz suite against live dev DB+auth: **29/29 pass**. Authored + ran 7
  net-new adversarial probes (token forgery: alg=none / alg-confusion / tampered-role; direct
  RLS bypass: cross-tenant UPDATE/INSERT; anti-enumeration): **7/7 pass**. All test users
  cleaned up (0 leftover). No confirmed open findings. RISK-2 understood + accepted; SEC-1 logged
  as a non-blocking tooling note. **Verdict: clean (GREEN)** — proceed to merge FE PR #39 and
  advance security→done.
