---
story_id: us_role_access_control
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: true
---

# Independent design review — Role-based access control (the authz spine)

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (mother reads/writes only her own data; foreign refused) | yes — §Tenant scoping helper; matrix (mother→`mother_id=sub`); Invariants | yes — Happy path "mother requests her own CHILDREN/VISITS/WALLET ⇒ scoped by mother_id=sub"; Failure "IDOR ⇒ Forbidden" | ok |
| AC-2 (nanuna reads only assigned in_care children) | yes — §Role matrix nanuna; `assertNanunaAssigned`; RLS `in_care` join | yes — Happy path "Nanuna with in_care custody ⇒ returns child incl. allergies/medical" | ok |
| AC-3 (reception_admin operator scope, not staff mgmt) | yes — §Role matrix reception_admin; RolesGuard; EDGE-2 controls | yes — Happy path "reception_admin lists today's visits"; Failure "operator over-reach / non-admin staff mgmt ⇒ 403" | ok |
| AC-4 (admin scope covers staff mgmt, still tenant-scoped) | yes — §Role matrix admin; AdminGuard; Invariants | yes — Happy path "admin invokes staff management ⇒ authorized (AdminGuard)" | ok |
| AC-5 (tenant scope from session, never client) | yes — §Tenant scoping helper (client id ignored/rejected); D-1; Invariants | yes — Boundary "client supplies different mother_id ⇒ ignored/rejected, scope stays session-derived" | ok |
| AC-6 (unauthorized refused before data + audited) | yes — §Denial auditing (`access.denied` exception filter); AccessDeniedAudit type | yes — Failure modes "every denial writes AUDIT_LOG access.denied, no leaked owner id/data" | ok |
| EDGE-1 (IDOR via swapped id; foreign==missing) | yes — `assertOwned` (foreign==missing); RLS backstop; Invariants | yes — Failure "IDOR ⇒ Forbidden identical to non-existent, no foreign data, both guard + RLS tested" | ok |
| EDGE-2 (operator over-reach: card token / staff mgmt) | yes — §Role matrix (reception_admin not raw card tokens / not staff mgmt) | yes — Failure "reception_admin reads card token / staff mgmt ⇒ Forbidden, audited" | ok |
| EDGE-3 (nanuna access ends at release) | yes — RLS join on `status='in_care'`; `assertNanunaAssigned`; Invariants | yes — Boundary "Nanuna requests child at/after release ⇒ access ends, in_care join no longer matches" | ok |
| EDGE-4 (unauthenticated/expired refused before any check) | yes — `JwtAuthGuard` 401 before role/tenant; Invariants (auth before authz) | yes — Boundary "token at expiry ⇒ 401 before any check"; Failure "no/invalid/expired ⇒ 401, no permissive default" | ok |
| EDGE-5 (role changed mid-session) | yes — D-5 (role read from JWT each request; new role on refresh); RISK-2 | yes — Boundary "role changed mid-session ⇒ next refreshed token governs; stale access doesn't persist" | ok |

All 6 ACs and all 5 EDGEs are addressed and have a Test Charter scenario. OOS items (auth itself,
staff provisioning, location scoping, field-level redaction) are correctly deferred, not implemented.

## Findings

### F-1 (advisory · concurrency/IDOR) — Service-role endpoints bypass the RLS backstop (residual gap is named, not closed)
The whole safety argument is two-layer defense-in-depth: even if an app-layer `scopeToTenant` is
forgotten, RLS returns zero foreign rows. RISK-1 correctly notes the one place this collapses — **an
endpoint running under the service-role key bypasses RLS entirely** — and routes it to Security. This
is the right call (it cannot be fully solved here, and sensitivity is `true` so Security will run), but
it is worth emphasizing because every other identity story in this batch (login lockout, staff invite)
deliberately uses the service-role admin client. For those endpoints the RLS backstop provides **no**
protection; correctness rests solely on the app-layer scope/guard. The IDOR golden-discipline test
("a deliberately un-scoped query returns zero foreign rows") only proves the anon/authed-JWT path, not
the service-role path.
**Suggested fix:** add an explicit convention (and a verify/Security check) that service-role code
paths must apply `scopeToTenant`/`assertOwned` themselves, and enumerate which endpoints run as
service-role so Security can review them specifically.
**Ref:** EDGE-1 / AC-5 / RISK-1

### F-2 (advisory · contract) — RLS role-change re-evaluation window (EDGE-5) is correct but the bound is unstated
D-5 resolves EDGE-5 via "role read from the JWT each request; new role on next refresh," which is sound
for the stateless-JWT architecture. The residual stale-elevation window equals the access-token
lifetime, which is set in `us_mother_login`/Supabase config, not pinned here. The design says "short
access-token lifetime" without a value, and defers instant revocation to Security. Acceptable, but the
contract should reference the concrete token TTL (owned by the login story) so the EDGE-5 window is a
known quantity rather than an assumption.
**Suggested fix:** cross-reference the access-token TTL from `us_mother_login`/Supabase config in the
EDGE-5 invariant so the stale-role window is bounded explicitly.
**Ref:** EDGE-5 / RISK-2 / Q-1

### F-3 (advisory · multi-tenancy) — Policy templates are correct but not installable yet; coverage relies on downstream discipline
The deliverable is correctly a guard layer + RLS *templates*, with only the `public.users` policies and
`auth.app_role()` helper installable now (most tenant tables don't exist). RISK-3 names the real
exposure: a future data table could ship without attaching its RLS policy. The mitigation ("owning
story attaches RLS on table creation; verify-engine checks RLS-on") is sound but is a process
obligation on stories not in this batch. This is acceptable for this cross-cutting story (it cannot
install policies on non-existent tables), but the "verify-engine must assert RLS-enabled on every new
tenant table" obligation should be recorded in the identity service doc as a hard gate, not just a note.
**Suggested fix:** record the "RLS-on + matching policy required for every new `mother_id`-bearing
table" rule as an explicit verify gate in the identity service documentation.
**Ref:** AC-1 / D-3 / RISK-3

## Verdict
pass — This is the authz spine done correctly: two-layer enforcement (NestJS guards + Postgres RLS,
same matrix), session-derived tenant scope only (the core IDOR defense, AC-5/D-1), foreign==missing
anti-enumeration (EDGE-1), 401-before-authz with no permissive default (EDGE-4), JWT-signature role
trust (no client-supplied role), nanuna care scope that ends at release via the `in_care` join
(EDGE-3), and centralized `access.denied` auditing (AC-6). Every AC and EDGE is addressed and tested,
including an explicit IDOR-via-RLS case proving a deliberately un-scoped query returns zero foreign
rows. No §M+3.1–3.6 golden race applies here (correctly noted). Sensitivity is correctly `true`. The
three findings are advisory — the most important (service-role RLS bypass) is properly routed to
Security, which will run because sensitivity is set. Advancing to dev.
