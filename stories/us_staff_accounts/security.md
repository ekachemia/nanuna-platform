---
story_id: us_staff_accounts
status: clean
author: security-agent
created: 2026-06-28
loop_counter: 0
triggered_by: "auth / permission-granting — admin staff provisioning + role change (privilege-grant act); credential establishment via invite token"
---

# Security Review — Staff account provisioning

## Scope

Reviewed under authorized realms: **Auth**, **Admin** (privilege escalation / role injection),
**PII** (staff email + credentials).
Environment: **local dev** (live Supabase dev DB via the Node `postgres` runner; Supabase Auth admin
API faked in the unit layer, real in the integration/race layer). Never production.

Endpoints / flows exercised:
- `POST /v1/identity/staff` (create staff — AdminGuard)
- `PATCH /v1/identity/staff/:id/role` (change role — AdminGuard)
- `GET /v1/identity/staff` (staff list — AdminGuard)
- `POST /v1/identity/staff/set-password` (invitee invite-token flow — intentionally not admin-gated)
- Data-layer role-column lockdown (`supabase/migrations/0003`, `0005`) and admin RLS policy
- `services/api/src/modules/identity/staff.{controller,service}.ts`,
  `dto/staff.dto.ts`, `auth/roles.guard.ts`, `auth/jwt-verifier.ts`

Live test suite: `pnpm --filter @nanuna/api test` → **77/77 passing** (12 files), including all
identity authz/race/redaction tests.

## Findings

No confirmed, exploitable findings. Every threat vector in tech.md §Threat Model was exercised and
the stated control held. No `open` findings — merge is not blocked by security.

### Finding SEC-1 (informational)

**Severity:** info

**Location:** `supabase/migrations/0005_staff_accounts.sql` — `"admin updates staff role"` RLS policy
(`FOR UPDATE USING/WITH CHECK jwt_app_role()='admin'`, no column restriction).

**Description:** The admin RLS policy added in 0005 widens an admin client's row *visibility* and
UPDATE eligibility on `public.users` but carries no column-level restriction on `role`. On its own
that would read as a role-injection path (an admin rewriting `role` directly via PostgREST). It is
**not** exploitable because migration 0003 already `REVOKE`s table-wide UPDATE and re-grants UPDATE
to `authenticated`/`anon` only on `email` (and `created_at`/`updated_at`) — never on `role`. Postgres
enforces column privileges independently of RLS, so an admin client's PATCH that touches `role` is
rejected (`permission denied for column role`) before any policy is evaluated. Verified directly
against the live dev DB: client roles hold UPDATE only on `email`; no table-wide UPDATE grant exists.
Role assignment remains exclusively server-side (service-role, in `StaffService` /
`handle_new_user()`).

**Recommendation:** No change required for merge. Defense-in-depth nicety for a future hardening pass:
scope the 0005 admin UPDATE policy's `WITH CHECK` to forbid `role` changes from the client path
explicitly, so the column-grant backstop is not the *sole* line — keeps the invariant legible if a
future migration ever re-grants a broader UPDATE. Advisory only.

**Status:** accepted (advisory; backstop confirmed effective)

---

## Controls Verified

| Control (tech.md §Threat Model) | Verified | Notes |
|---|---|---|
| `AdminGuard` (role=admin) on create-staff, change-role, staff list | yes | Controller wires `JwtAuthGuard + AdminGuard + @AdminOnly` on all three; `set-password` correctly not gated (invitee flow). Guard 403s for `reception_admin`/`nanuna`/`mother` and fail-closed when no principal — `authz.guard.test.ts` (13), `staff.test.ts` ac3 wiring, `access-denied-audit.test.ts`. |
| Service-role key server-side only; `role` written only server-side | yes | `SUPABASE_SECRET_KEY` in `.env` consumed only by the service-role client; publishable key used only for the invitee anon flow. Data-layer probe: client roles have no UPDATE on `role`. |
| Role-change input constrained to operator roles (no `admin`/`mother` mint) | yes | Zod `z.enum(['reception_admin','nanuna'])` on create + change-role; `edge2_*` tests reject `mother`/`admin`/unknown for both. JWT role read only from signed `app_metadata.role` claim (`jwt-verifier.ts`) — not tamperable from the request. |
| No client-side role injection / self-escalation | yes | `role-self-escalation.test.ts` (4) — mother's anon PostgREST `role` PATCH rejected for every privileged target; live grant probe confirms `role` not client-writable (0003). 0005 admin policy adds visibility only (SEC-1). |
| Last-admin guard serializes on the admin SET (never zero admins) | yes | `changeRole` locks `WHERE role='admin' FOR UPDATE`, then counts, then demotes, all in one txn. Live cross-demotion race `staff-last-admin-race.test.ts` — exactly one demotion commits, one `last_admin_protected`, `count(admin) ≥ 1` always. RISK-2 holds live. |
| Admin never learns/sets staff password (invite flow) | yes | Admin supplies no password; invitee sets it via single-use `token_hash` (`verifyOtp(invite)` + `updateUser`). `ac2_*` confirms account becomes usable; `edge3_*` confirms expired/used token changes nothing (single-use + TTL). |
| Audit every create/role-change with before/after; redact passwords | yes | `staff.account_created` (actor+target+role), `staff.role_changed` (before/after role, in-txn), `staff.password_set`. `password_never_written_anywhere_on_create` asserts no password/token shape in audit; login/signup redaction tests corroborate. |

7/7 controls verified.

## Residual Risk

- **SEC-1 (accepted):** the 0005 admin UPDATE RLS policy has no explicit `role`-column guard; the
  effective block is the 0003 column-grant lockdown, confirmed live. Acceptable: column privileges are
  enforced independently of RLS, so the backstop is robust. Advisory hardening noted, not required.
- **MVP rate-limit reliance** (per tech.md / brief): accepted/advisory, not looped.
- **Account-enumeration parity** on the admin-only create endpoint (explicit `email_in_use` to a
  trusted admin): accepted, consistent with prior identity decisions; not looped.
- **Staff deactivation/offboarding** (spec Q-1) and the **finer last-admin rule** (self-demotion vs
  require-second-admin, spec Q-2) are out of scope for this story; the conservative "never zero
  admins" floor ships and is verified.

## Decisions Log

- 2026-06-28 — Round 0 (initial review). tech.md `sensitivity: true`; review triggered.
  Exercised all 7 threat vectors across Auth/Admin/PII realms against the live dev DB.
  Ran `pnpm --filter @nanuna/api test` → 77/77 pass (incl. AdminGuard 403 wiring, EDGE-2 role-injection
  rejection, live cross-demotion last-admin race, 0003 role-column self-escalation block, invite-token
  single-use, password redaction). Independently probed the live DB to confirm client roles have no
  UPDATE grant on `public.users.role` (role-injection backstop). One informational finding (SEC-1,
  accepted — backstop confirmed effective). **No confirmed exploitable findings → clean pass; merge
  not blocked. Proceeding to gate_merge + merge frontend PR #47 + advance(security→done).**
