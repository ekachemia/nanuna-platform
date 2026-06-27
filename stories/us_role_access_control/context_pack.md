---
story_id: us_role_access_control
services: [identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§4 Onboarding & profiles", "§7 Child custody", "§M Entities & schema", "§M+2 Audit requirements"]
---

# Context Pack — us_role_access_control

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.
This is the **authz spine** — the contract every other story reuses.

## Service: identity (cross-cutting enforcement)

### What this story produces (the reusable contract)
- **NestJS guard layer:** `JwtAuthGuard` (resolves `Principal {userId, role, motherId}` from the
  Supabase JWT; 401 on missing/expired *before* any role/tenant check), `RolesGuard` + `@Roles(...)`,
  `AdminGuard` + `@AdminOnly()` (consumed by `us_staff_accounts`), `@CurrentPrincipal()`.
- **Tenant-scope helper (the IDOR defense):** `scopeToTenant(query, principal)` injects
  `mother_id = principal.motherId`; `assertOwned(row, principal)` re-checks ownership (foreign==missing,
  EDGE-1); `assertNanunaAssigned(childId, principal)` (in_care join, AC-2/EDGE-3).
- **Postgres RLS backstop:** policy templates keyed on `auth.uid()` (= mother_id) + `auth.app_role()`
  (JWT `app_metadata.role`). Mother own-row; nanuna via assigned `in_care` custody; reception_admin/admin
  operator scope; admin staff management on `public.users`; `audit_log` service-role only.

### Role access matrix (D-2 — enforced in BOTH layers)
- **mother** → only rows where `mother_id = sub` (CHILDREN, VISITS, CUSTODY_RECORDS, WALLETS,
  LINE_ITEMS, BOOKINGS). (AC-1)
- **nanuna** → children only via an `in_care` CUSTODY_RECORDS row with `nanuna_id = sub`; access ends
  at release (AC-2/EDGE-3); incl. allergies/medical/special-needs for care (§7/§4).
- **reception_admin** → operator scope across mothers per duties; NOT staff mgmt; NOT raw card tokens
  (AC-3/EDGE-2).
- **admin** → reception_admin scope + staff management; still tenant-scoped on mother data (AC-4).

### Invariants That Apply
- Tenant scope is ALWAYS session-derived `mother_id`; client-supplied id never widens access (AC-5/D-1).
- Auth before authz: no/expired token ⇒ 401 before any check; never a permissive default (EDGE-4).
- Foreign row ⇒ not-found/forbidden indistinguishably; a valid id is never enough (EDGE-1, anti-IDOR/enum).
- Role read from the JWT each request; refreshed token after a role change carries the new role (EDGE-5).
- Every denial refused before any tenant data is touched + written to `AUDIT_LOG access.denied` (no
  leaked owner data, AC-6).
- Two layers, one matrix: a forgotten app-layer scope still can't leak — RLS returns zero foreign rows.

### Entities (scoping anchors; tables owned by other stories)
- `public.users` (RLS extended here), `public.audit_log` (action `access.denied`).
- Scoped by `mother_id`: CHILDREN, VISITS, CUSTODY_RECORDS, WALLETS, LINE_ITEMS, BOOKINGS (policies
  attached by each owning story from the templates defined here).
- `CUSTODY_RECORDS.nanuna_id` + `status='in_care'` = the nanuna care-scope anchor (§7).

### Schema delta this story makes
- No new tables/columns. Adds `auth.app_role()` SQL helper, extends `public.users` RLS to the full
  matrix, and defines the canonical RLS policy templates other stories install on table creation.

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| us_role_access_control ← us_mother_login | (consumer of session) | Supabase JWT (role+sub) | Login mints it; this story enforces on top each request. |
| us_role_access_control ↔ us_staff_accounts | mutual | `AdminGuard` / `app_metadata.role` | This story owns the guard; staff_accounts mints roles + updates the claim (EDGE-5). |
| us_role_access_control → all data stories | (provider of pattern) | guards + RLS templates | profiles/billing/childcare/payments/scheduling attach the policies when they create tenant tables. |

## Concurrency / golden races
- **None of §M+3.1–3.6 apply** (those govern visit/custody/booking/settlement). The discipline that
  applies: enforce at the **data boundary** (RLS), not best-effort app code — tested by an IDOR-via-RLS
  case (a deliberately un-scoped query must return zero foreign rows).
