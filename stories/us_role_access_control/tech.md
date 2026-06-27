---
story_id: us_role_access_control
status: draft
author: tech-architect
created: 2026-06-26
services:
  - identity
sensitivity: true
verdict: ready
complexity: medium
services_modified: [identity]
services_read: []
service_description_review_needed: yes
---

# Tech Design — Role-based access control (the authz spine)

## Summary

This is the **§3 authz spine** — the single enforcement contract every other story reuses, and the
central **IDOR / cross-tenant-leak** defense. It is realized as **defense in depth in two layers**,
both keyed off the Supabase JWT minted by `us_mother_login`:

1. **NestJS guard layer** — a `JwtAuthGuard` resolves the principal `{ sub (= mother_id tenant root,
   §3), role }` from the JWT (rejecting absent/expired tokens → 401 *before* any role/tenant check,
   EDGE-4), plus a `RolesGuard`/`AdminGuard` that gate endpoints by role. A reusable **tenant-scope
   helper** forces every tenant-owned read/write to filter by the **session-derived `mother_id`**,
   never a client-supplied id (AC-5 / D-1 — the core IDOR defense).
2. **Postgres Row-Level Security (RLS)** — the **backstop** so that even a query that forgets the
   app-layer scope cannot leak across tenants. Policies use `auth.uid()` (= `mother_id`) and the JWT
   `app_metadata.role` claim: mother → own rows; nanuna → children with an `in_care` custody row
   assigned to her; reception_admin/admin → operator scope per duties; admin → staff management.

The product of the two layers: knowing a valid id is **never** sufficient to read a row (EDGE-1).
Every denial is refused **before** any tenant data is touched and is written to `AUDIT_LOG` as a
permission/security event (AC-6). This story adds almost no net-new tables — it codifies the
**guard + RLS pattern** and the two cross-cutting screens (`/403`, `/login?expired=1`); the policies
themselves attach to tables owned by other stories/services (CHILDREN, VISITS, CUSTODY_RECORDS,
WALLETS, LINE_ITEMS, BOOKINGS) as those land, following the template established here.

## Proposed Approach

- **Principal resolution (`JwtAuthGuard`):** verify the Supabase JWT (JWKS / project JWT secret),
  extract `sub` (→ `mother_id` tenant root for mothers; the user id for staff) and `role` (from
  `app_metadata.role`). No/invalid/expired token ⇒ **401** immediately, before any role or tenant
  evaluation (EDGE-4) — never a permissive default. The resolved principal is attached to the request;
  it is the **only** source of tenant scope (AC-5).
- **Role gating (`RolesGuard` / `AdminGuard`):** decorators (`@Roles('reception_admin','admin')`,
  `@AdminOnly()`) declare the allowed roles per route; a request whose `role` isn't permitted ⇒
  **403** (AC-3/AC-4; `AdminGuard` is what `us_staff_accounts` consumes). The role is read from the
  **JWT each request**, so a refreshed token after a role change carries the new role (EDGE-5).
- **Tenant scoping helper (the IDOR defense, D-1/AC-1/AC-5):** a single utility every data read/write
  routes through — `scopeToTenant(query, principal)` injects `WHERE mother_id = :principal.sub` for
  mother-owned resources. A client-supplied `mother_id` (param/body/path) is **ignored** for scope;
  if present and differing it is rejected, never widening access (AC-5). For an ownership re-check on a
  by-id fetch, the helper requires the row's `mother_id` to equal the principal's — a found-but-foreign
  row returns **not-found/forbidden indistinguishably** (EDGE-1, no enumeration oracle).
- **Role access matrix (D-2), enforced in both layers:**
  - **mother** — read/write only rows where `mother_id = sub` (CHILDREN, VISITS, CUSTODY_RECORDS,
    WALLETS, LINE_ITEMS, BOOKINGS). (AC-1)
  - **nanuna** — read children only via an `in_care` CUSTODY_RECORDS row with `nanuna_id = sub`
    (incl. allergies/medical/special-needs for care, §7/§4); access **ends at release** (EDGE-3 —
    the policy joins on `status='in_care'`, so a released child stops resolving); no other tenant data. (AC-2)
  - **reception_admin** — operator scope across mothers for duties (today's visits, check-in/out,
    café/retail, open/close visits); **not** staff management; **not** raw card tokens (EDGE-2). (AC-3)
  - **admin** — everything reception_admin can do **plus** staff management; still tenant-scoped on
    mother-owned data (elevation grants staff management, not blanket tenant access). (AC-4)
- **RLS backstop (the second layer):** enable RLS on every tenant-owned table; policies use
  `auth.uid()` and a JWT role accessor (e.g. `auth.jwt() -> 'app_metadata' ->> 'role'`). The mother
  own-row policy and the `audit_log` service-role-only policy from `us_mother_signup` are extended into
  the full matrix here. This story defines the **canonical policy templates**; data-owning stories
  attach them to their tables as those tables are created (the policies are listed as a reusable
  pattern, not all installable now since most tables don't yet exist).
- **Denial auditing (AC-6):** a centralized exception filter/interceptor catches authz failures
  (403 from guards/scope, the foreign-row not-found) and writes `AUDIT_LOG` with action
  `access.denied` (actor = principal or null; attempted resource type + a non-leaking reference;
  reason). 401s (unauthenticated, EDGE-4) are logged at a lower volume (no principal). Audit volume
  policy (every denial vs suspicious patterns) is spec **Q-3 → Security**.
- **Two cross-cutting screens:** `/403` Forbidden (authenticated-but-unauthorized; identical for
  missing vs forbidden, EDGE-1) and `/login?expired=1` Session-expired (reuses the `us_mother_login`
  Login form + banner; preserves return-to-route, re-runs authz after re-login, EDGE-5). No data is
  ever rendered before authz resolves.
- **No new tables;** RLS policies, the JWT role accessor SQL helper, and any GRANTs are emitted into
  `supabase/migrations/`. Guards/decorators/helpers live in `services/identity/` and are imported by
  every other NestJS module.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS guards + helpers)

```ts
export type AppRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';

// Resolved once per request from the Supabase JWT; the ONLY source of tenant scope (AC-5).
export interface Principal {
  userId: string;            // sub
  role: AppRole;
  motherId: string | null;   // = userId when role==='mother'; null for staff (no tenant root of their own)
}

// Guard surface other modules consume
export declare class JwtAuthGuard {}        // 401 on missing/expired/invalid (EDGE-4)
export declare class RolesGuard {}          // 403 when role ∉ @Roles(...)
export declare class AdminGuard {}          // 403 unless role==='admin' (used by us_staff_accounts)

// Decorators
export declare function Roles(...roles: AppRole[]): MethodDecorator;
export declare function AdminOnly(): MethodDecorator;
export declare function CurrentPrincipal(): ParameterDecorator; // inject Principal into handlers

// The IDOR defense — every tenant-owned read/write goes through this.
export interface TenantScope {
  // Injects `mother_id = principal.motherId` into a Drizzle query for mother-owned resources.
  scopeToTenant<Q>(query: Q, principal: Principal): Q;
  // Ownership re-check for a by-id fetch; foreign/missing both yield the same Forbidden (EDGE-1).
  assertOwned(row: { motherId: string } | null, principal: Principal): asserts row;
  // Nanuna care scope: child resolvable only via an in_care custody row assigned to her (AC-2/EDGE-3).
  assertNanunaAssigned(childId: string, principal: Principal): Promise<void>;
}

// Authz failures are surfaced as these HTTP shapes (uniform across the app):
//  401 -> { status: 'session_expired' }      (EDGE-4)  -> UI: /login?expired=1
//  403 -> { status: 'forbidden' }            (AC-3/4/6) -> UI: /403  (identical for missing-vs-forbidden, EDGE-1)
export type AuthzError =
  | { status: 'session_expired' }
  | { status: 'forbidden' };

// AUDIT_LOG denial event (AC-6)
export interface AccessDeniedAudit {
  action: 'access.denied';
  actorUserId: string | null;     // null when unauthenticated
  entity: string;                  // resource type, e.g. 'children' — never the owner's id/data
  reason: 'role' | 'tenant_scope' | 'not_assigned' | 'unauthenticated';
}
```

### Invariants

- Tenant scope is **always** the session-derived `mother_id` (`principal.motherId`), never a
  client-supplied id; a differing client id can never widen access (AC-5 / D-1).
- Authentication runs **before** authorization: no/expired/invalid token ⇒ 401 before any role/tenant
  check, never a permissive default (EDGE-4).
- A mother reads/writes only rows with `mother_id = sub` (AC-1); a foreign row returns
  not-found/forbidden **indistinguishably** — a valid id is never sufficient (EDGE-1).
- A nanuna resolves a child **only** via an `in_care` CUSTODY_RECORDS row assigned to her; access ends
  on release (AC-2 / EDGE-3).
- reception_admin has operator scope per duties only — not staff management, not raw card tokens
  (AC-3 / EDGE-2); admin adds staff management but stays tenant-scoped on mother data (AC-4).
- Role is read from the JWT each request, so a refreshed token after a role change carries the new
  role (EDGE-5); enforcement is identical in the guard layer and the RLS backstop (two layers, same
  matrix).
- Every authz denial is refused before any tenant data is read/written and is written to `AUDIT_LOG`
  as `access.denied` with no leaked owner data (AC-6).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| (no new tables) | — | This story codifies guards + RLS policy templates; tables are owned by other stories. |
| `public.users` | RLS extended | Full role matrix on top of the own-row policy from `us_mother_signup`. |
| `public.audit_log` | (existing) | Appended with `access.denied`; service-role-only (from `us_mother_signup`). |
| CHILDREN / VISITS / CUSTODY_RECORDS / WALLETS / LINE_ITEMS / BOOKINGS | RLS template | Canonical policies defined here; **attached by the owning story** when each table is created. |

### New / modified columns

No new columns. (Tenant scoping relies on the existing `mother_id` FK columns defined in §M for each
tenant-owned table, and on `CUSTODY_RECORDS.nanuna_id` + `status` for the nanuna scope.)

### RLS policy templates (the reusable pattern — the deliverable)

```sql
-- JWT accessors (Supabase): auth.uid() = sub; role from app_metadata.
-- create a helper for readability:
create or replace function auth.app_role() returns text
  language sql stable as $$ select (auth.jwt() -> 'app_metadata' ->> 'role') $$;

-- Mother own-row (applies to every mother-owned table T with a mother_id column):
--   USING (mother_id = auth.uid())  WITH CHECK (mother_id = auth.uid())
-- Operator read (reception_admin/admin) per duty tables:
--   USING (auth.app_role() in ('reception_admin','admin'))
-- Nanuna care scope (CHILDREN via assigned in_care custody):
--   USING (exists (select 1 from custody_records c
--                  where c.child_id = children.id
--                    and c.nanuna_id = auth.uid()
--                    and c.status = 'in_care'))
-- Admin staff management on public.users (from us_staff_accounts):
--   USING (auth.app_role() = 'admin')
-- audit_log: NO client policy (service-role only).
```

### Migration steps

1. `create function auth.app_role()` (stable) — reversible: `drop function`.
2. Extend `public.users` RLS with the operator/admin read policies (own-row policy already exists) —
   reversible: drop the added policies.
3. Provide the canonical policy templates above as a documented, reusable migration snippet; the
   owning story enables RLS + attaches the matching policy when it creates each tenant table
   (CHILDREN, VISITS, …). — reversible per policy.
4. No Supabase config change beyond what `us_mother_signup`/`us_mother_login` already set (JWT carries
   `app_metadata.role`).

## Test Charter

### Happy path
- Mother requests her own CHILDREN/VISITS/WALLET ⇒ rows returned, all scoped by `mother_id = sub`. (AC-1)
- Nanuna with an `in_care` custody row assigned to her requests that child ⇒ returns the child incl.
  allergies/medical/special-needs. (AC-2)
- reception_admin lists today's visits / posts café charges ⇒ authorized across mothers per duties. (AC-3)
- admin invokes staff management (via `us_staff_accounts`) ⇒ authorized (`AdminGuard`). (AC-4)

### Boundary / edge cases
- Client supplies a `mother_id` (param/body/path) different from the session's ⇒ the supplied id is
  ignored/rejected; scope stays session-derived; access is not widened. (AC-5)
- Nanuna requests a child **at the moment of / after release** ⇒ access ends; the `in_care` join no
  longer matches ⇒ Forbidden. (EDGE-3)
- Token exactly at expiry boundary ⇒ treated as expired ⇒ 401 before any role/tenant check. (EDGE-4)
- Role changed mid-session (`us_staff_accounts` AC-4) ⇒ on the next (refreshed) token the new role
  governs; stale elevated access does not persist. (EDGE-5)

### Failure modes
- **IDOR:** mother requests another mother's CHILDREN/VISITS/WALLET by swapped id ⇒ Forbidden,
  **identical** response to a non-existent id (no enumeration), no foreign data disclosed,
  `AUDIT_LOG access.denied(reason='tenant_scope')` written. (AC-1 / EDGE-1 / AC-6) — both guard layer
  and **RLS backstop** tested (a query that omits the app-layer scope still returns zero foreign rows).
- **Operator over-reach:** reception_admin reads a mother's raw card token or hits staff management ⇒
  Forbidden (out-of-duty / not admin), audited. (EDGE-2 / AC-3)
- **Unauthenticated/expired:** request with no/invalid/expired session ⇒ 401 *before* any check,
  routed to `/login?expired=1`, no permissive default. (EDGE-4)
- **Non-admin staff management:** reception_admin/nanuna/mother hits an `@AdminOnly()` route ⇒ 403,
  audited (this is the check `us_staff_accounts` AC-3 relies on). (AC-3/AC-4)
- Every denial writes `AUDIT_LOG access.denied` with no leaked owner id/data (redaction). (AC-6)

### Concurrency / golden races
- **None of §M+3.1–3.6 apply** (those govern visit/custody/booking/settlement). The discipline that
  *does* apply: enforcement at the **data boundary** (RLS), not best-effort app code — verified by the
  IDOR-via-RLS test above (a deliberately un-scoped query returns zero foreign rows).

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase JWT verification | real (local `supabase start`) | guard verifies real tokens; expiry → 401 |
| Postgres RLS | real | run queries under a mother/nanuna/operator JWT context; assert cross-tenant rows are invisible even without app scope |
| `us_mother_login` session | real | consumes the JWT (role+sub) that login mints |
| `us_staff_accounts` | real (integration) | `AdminGuard` gates create/role-change; role-change reflected in JWT on refresh (EDGE-5) |
| audit_log | real | `access.denied` rows written on each denial; no owner data leaked |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- **All tenant-owned data** — children + their health data (§4 sensitive), visits, wallets/card
  tokens, line items, bookings, custody records. This is the story whose failure exposes everything;
  the central risk is **cross-tenant leakage (IDOR)**.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| IDOR — valid id of another mother's resource | high | high | Session-derived `mother_id` scope (AC-5/D-1) + **RLS backstop**; ownership re-check; foreign==missing (EDGE-1); both layers tested |
| Forgotten app-layer scope on a new endpoint | med | high | RLS denies cross-tenant rows even if the app forgets — defense in depth (D-3) |
| Privilege escalation via tampered JWT role | low | high | JWT signature verified; role read only from signed `app_metadata`; never from request body/headers |
| Operator over-reach (desk reads card tokens / staff mgmt) | med | med | Per-duty role matrix (D-2); raw card token never operator-readable (EDGE-2); `AdminGuard` for staff mgmt |
| Nanuna stale access after release | med | med | Care scope joins `status='in_care'`; released child stops resolving (EDGE-3) |
| Unauthenticated default-permissive | low | high | 401 before any check; no default scope (EDGE-4) |
| Stale elevated role after demotion | low | high | Role read from JWT each request; refreshed token carries new role (EDGE-5); short token lifetime |
| Enumeration via forbidden-vs-missing divergence | med | med | Identical not-found/forbidden response + constant-ish timing (EDGE-1) |
| Audit gaps on denials | low | med | Centralized denial audit `access.denied` (AC-6); volume policy → Q-3/Security |

### Controls required
- Two-layer enforcement: NestJS guards + Postgres RLS, same matrix (D-3).
- Session-derived tenant scope only; client-supplied ids never widen access.
- 401-before-authz; no permissive default; signed-JWT role only.
- Identical missing/forbidden responses (anti-enumeration); centralized denial auditing.
- RLS enabled on every tenant-owned table (attached by owning stories from the templates here).

## Risks

### RISK-1 (high): A new endpoint forgets the app-layer tenant scope
The most likely real-world failure: a future story adds a read and forgets `scopeToTenant`. Blast
radius: cross-tenant leak. Mitigation: the **RLS backstop** makes the omission non-leaking (zero
foreign rows), and the `scopeToTenant`/`assertOwned` helpers + lint/review convention make the correct
path the easy path. This is exactly why the design is two-layer (D-3). Residual: an endpoint that runs
under the service-role key bypasses RLS — such endpoints must be explicitly reviewed (flag to Security).

### RISK-2 (med): RLS `app_metadata.role` claim staleness vs JWT refresh
RLS and guards read the role from the JWT; between a role change and the next token refresh the old
role persists (EDGE-5). Blast radius: a brief window of stale access. Mitigation: short access-token
lifetime; `us_staff_accounts` updates `app_metadata` so the next refresh is correct; if instant
revocation is needed, tech can force re-auth on role change (UX Q-1). Non-blocking; → Security.

### RISK-3 (med): Policy templates not yet installable (most tables don't exist)
The full matrix targets CHILDREN/VISITS/etc. which other stories create later; only the `public.users`
policies are installable now. Blast radius: a table could ship without its RLS policy. Mitigation: the
canonical templates + the "owning story attaches RLS on table creation" rule are recorded here and in
the identity service doc; verify-engine for each data story must check RLS-on. Non-blocking.

## Non-Functional Requirements
- **NFR-1**: Guard overhead (JWT verify + scope inject) p95 < 10ms per request (JWKS cached).
- **NFR-2**: RLS adds no N+1; tenant predicates ride existing `mother_id` / custody indexes.
- **NFR-3**: Authz decision is deterministic and identical between the guard and RLS layers for the
  same principal + resource (no layer is laxer than the other).

## Dependencies
- **DEP-1**: `us_mother_login` mints the JWT (role + sub) this story consumes; `us_mother_signup`
  established `public.users`, `audit_log`, `app_metadata.role`, and the mother own-row RLS this extends.
- **DEP-2**: `us_staff_accounts` consumes the `AdminGuard` and sets `app_metadata.role` on role change
  (EDGE-5) — the two stories are mutually referencing; this one owns the guard, that one owns minting.
- **DEP-3**: Data-owning stories (profiles/CHILDREN, billing/VISITS+LINE_ITEMS, childcare/CUSTODY_RECORDS,
  payments/WALLETS, scheduling/BOOKINGS) attach the RLS policy templates defined here when they create
  their tables.

## Decisions Log

### D-1 (from spec): Tenant scope source — session-derived `mother_id`, never client input
**Chosen: scope every mother-owned read/write by `principal.motherId` (= JWT `sub`)**
Rationale (spec D-1, §3): the ownership spine is `mother_id`; a client-supplied id can never widen
access — the core IDOR defense (AC-5). Considered and rejected: trusting + validating a request
`mother_id` (invites IDOR if any path forgets the check).

### D-2 (from spec): Role access matrix
**Chosen: mother (own) · nanuna (assigned in_care children, read) · reception_admin (operator duties) ·
admin (staff mgmt + operator, still tenant-scoped on mother data)**
Rationale (spec D-2, §3/§7): least-privilege per role. Considered and rejected: flat "staff = full
access" (over-exposes sensitive child data).

### D-3: Two-layer enforcement — NestJS guards + Postgres RLS (answers spec Q-1)
**Chosen: guards/scope helper in the app layer + RLS backstop at the data boundary, same matrix**
Rationale (spec D-3, Q-1; locked architecture: Supabase RLS reinforcing §3): one central contract,
enforced where data lives so a forgotten app-layer check still cannot leak (RISK-1). Considered and
rejected: per-endpoint ad-hoc checks only (high IDOR risk — spec rejected); RLS-only (poor 401/403
ergonomics, no role-decorator DX); guards-only (a single forgotten scope leaks).

### D-4 (from spec): Central enforcement as a shared contract
**Chosen: one authorization contract (guards + helper + policy templates) reused by every story**
Rationale (spec D-3): authorization decided in one place, not re-implemented per endpoint. Considered
and rejected: per-endpoint checks (drift + omission risk).

### D-5: Mid-session role change handled via JWT refresh (answers spec Q-1 / EDGE-5)
**Chosen: role read from the JWT each request; new role takes effect on next token refresh**
Rationale: stateless Supabase JWT (inherited `us_mother_login` D-4); `us_staff_accounts` updates
`app_metadata.role`, so the refreshed token carries it. Considered and rejected: a server-side session
store for instant revocation (more state; deferred unless Security requires instant revocation — Q-1).

## Challenges back to BA
(none — verdict: ready. Carried-forward, non-blocking: Q-1 authorization mechanism / mid-session
re-evaluation → **resolved** as two-layer guards+RLS with JWT-refresh role re-eval (D-3/D-5); Q-2 admin
modeling → **resolved** as a distinct enum role (aligned with `us_staff_accounts` D-1); Q-3 denial
audit volume → Security; service-role endpoints bypass RLS → flag to Security (RISK-1).)
