---
story_id: us_staff_accounts
status: draft
author: tech-architect
created: 2026-06-26
services:
  - identity
sensitivity: true
verdict: ready
complexity: small
services_modified: [identity]
services_read: []
service_description_review_needed: yes
---

# Tech Design — Staff account provisioning

## Summary

Staff (`reception_admin`, `nanuna`) are **provisioned by an admin, never self-signed-up** (§3, spec
D-2). This is built on the **Supabase Auth admin API** (`auth.admin.inviteUserByEmail`) called from
the NestJS `identity` module with the **service-role key**: the admin supplies an email + a target
operator role, the server creates the `auth.users` row with `email_confirm` deferred and writes the
`role` server-side into `app_metadata` (and, via the existing `handle_new_user` trigger from
`us_mother_signup`, into `public.users`). Supabase emails the invite (Resend SMTP); the invitee sets
their own password via the invite link — the admin never sees it (D-2). The role enum is extended to
`{mother, reception_admin, nanuna, admin}` (the new 4th role; resolves spec Q-3 — **`admin` is a
distinct enum role**, not a flag). Every create and role change is a **permission event** audited
with before/after (§M+2, D-3). All authorization ("only an admin may do this", AC-3) is **enforced
by `us_role_access_control`** — this story relies on that guard rather than re-implementing it.

The work is small: it adds no new tables (reuses `public.users` + `audit_log` from `us_mother_signup`),
adds one enum value, two endpoints (create staff, change role), and the invite-acceptance handling.

## Proposed Approach

- **Role enum extension:** add `'admin'` to `user_role` (now `{mother, reception_admin, nanuna,
  admin}`). This is the architecture-locked 4th role backing `us_staff_accounts`/`us_refund` and
  resolves spec Q-3 (distinct role, not a flag — D-1 below). `business_logic.md` §3 already records
  the `admin` addition (2026-06-26), so this is a documented, non-blocking alignment.
- **Create staff** (`POST /v1/identity/staff`, admin-only): the `AdminGuard` (from
  `us_role_access_control`) requires `role=admin`. Validate the **target role ∈ {reception_admin,
  nanuna}** (EDGE-2 — `mother`/`admin`/unknown rejected). Normalize email (trim + lowercase). In one
  transaction:
  1. Pre-check `public.users` for an existing email ⇒ EDGE-1 explicit "email already in use"
     (idempotent: no second row). The unique index on `users.email` is the hard backstop.
  2. Call `auth.admin.inviteUserByEmail(email, { data: {}, app_metadata: { role } })` (service-role).
     Supabase creates an unconfirmed `auth.users`; the trigger mirrors it into `public.users` with the
     server-set `role`. Supabase sends the invite email via Resend SMTP.
  3. Write `AUDIT_LOG staff.account_created` (actor = admin; target user id + assigned role; §M+2).
- **Invite acceptance / set-password** (the `/staff/accept/:token` screen, AC-2): the invite link
  carries a Supabase `token_hash` (type `invite`); the client calls
  `auth.verifyOtp({ type: 'invite', token_hash })` to obtain a short-lived session, then
  `POST /v1/identity/staff/set-password` with a new password (≥8, inherited `us_mother_signup` D-4).
  The server sets the password via the recovery/invite session, marks the account usable
  (`email_confirmed_at` set by Supabase on invite acceptance), and writes `AUDIT_LOG staff.password_set`.
  Expired/used invite ⇒ EDGE-3 "invite expired" result; the account stays unusable until a valid
  invite completes. Re-issue is a fresh `inviteUserByEmail` for the same email (rotates the token).
- **Change role** (`PATCH /v1/identity/staff/:id/role`, admin-only): validate target ∈ {reception_admin,
  nanuna} (EDGE-2). The **last-admin guard** (EDGE-4) must serialize on the **invariant** (the size of
  the admin set), not on one arbitrary row — locking only the target row fails the cross-demotion race
  (D-5, RISK-2 refuted). In one transaction:
  1. **Lock the whole admin set first:** `SELECT id FROM public.users WHERE role = 'admin' FOR UPDATE`.
     This takes row locks on **every** current admin row, so any two concurrent transactions that touch
     an admin (e.g. A demoting B while B demotes A) contend on overlapping locks and serialize — the
     second one blocks until the first commits, then re-reads the now-reduced set.
  2. **Count, then guard:** with the admin set locked, count `role='admin'`; if applying this change
     would drop that count below 1 (i.e. the target is the last `admin` and is being demoted to an
     operator role), reject with `last_admin_protected` and make no mutation (EDGE-4).
  3. **Apply:** read the target row, then update both `public.users.role` and
     `auth.users.app_metadata.role` (so the JWT claim is correct on next token refresh — mid-session
     re-evaluation is `us_role_access_control` EDGE-5), and write `AUDIT_LOG staff.role_changed` with
     **before/after** role (§M+2, D-3).

  *Acceptable alternative (mention, not chosen as primary):* run the transaction at **SERIALIZABLE**
  isolation and retry on serialization failure — consistent with the approach `us_mother_login`
  already uses. The `FOR UPDATE`-on-the-admin-set approach is chosen primary because it serializes only
  the (rare) admin-touching writes without forcing a retry loop on the hot path.
- **Authorization (AC-3):** non-admins (`reception_admin`, `nanuna`, `mother`) attempting create or
  role-change are refused by the `AdminGuard` (403, `us_role_access_control`); the denied attempt is
  audited there (AC-6 of that story). This story does not re-implement the check.
- **Drizzle:** the `user_role` enum gains `'admin'`; no new tables. The enum-add and any RLS allowing
  an admin to read/update staff rows (vs the own-row RLS from `us_mother_signup`) are emitted as SQL
  into `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
export type AppRole = 'mother' | 'reception_admin' | 'nanuna' | 'admin';
export type OperatorRole = Extract<AppRole, 'reception_admin' | 'nanuna'>; // mintable by an admin

// POST /v1/identity/staff  (AdminGuard: role=admin)
export const CreateStaffRequest = z.object({
  email: z.string().email().transform((e) => e.trim().toLowerCase()),
  role: z.enum(['reception_admin', 'nanuna']), // EDGE-2: mother/admin/unknown rejected by schema
});
export type CreateStaffRequest = z.infer<typeof CreateStaffRequest>;

export type CreateStaffResult =
  | { status: 'invited'; user: StaffUser }        // AC-1: created + invite emailed
  | { status: 'email_in_use' };                   // EDGE-1

export interface StaffUser {
  id: string;
  email: string;
  role: OperatorRole | 'admin';
  status: 'invite_pending' | 'active';            // active once password set (AC-2)
  createdAt: string;
}

// POST /v1/identity/staff/set-password  (called with an invite/recovery session)
export const SetStaffPasswordRequest = z.object({
  password: z.string().min(8),                    // inherited us_mother_signup D-4
});
export type SetStaffPasswordResult =
  | { status: 'password_set' }                     // AC-2 → account usable
  | { status: 'invite_expired_or_used' };          // EDGE-3

// PATCH /v1/identity/staff/:id/role  (AdminGuard: role=admin)
export const ChangeRoleRequest = z.object({
  role: z.enum(['reception_admin', 'nanuna']),     // EDGE-2
});
export type ChangeRoleResult =
  | { status: 'role_changed'; from: AppRole; to: OperatorRole } // AC-4 (before/after audited)
  | { status: 'last_admin_protected' }                          // EDGE-4
  | { status: 'not_found' };

// GET /v1/identity/staff  (AdminGuard) — for the admin Staff list
export interface ListStaffResponse { staff: StaffUser[]; }
```

### Invariants

- A staff `USERS` row is created with `role ∈ {reception_admin, nanuna}` set **server-side only**,
  never from the client/admin-typed password (AC-1, D-2). `mother` and `admin` are not mintable via
  this endpoint (EDGE-2; `admin` elevation is provisioned out-of-band/seeded, not by this flow).
- Email is unique, case-insensitive, normalized across all roles (EDGE-1) — same index as `us_mother_signup`.
- The admin **never** learns the staff password; it is set only by the invitee via the invite link (D-2).
- Only `role=admin` may create staff or change roles (AC-3) — enforced by `us_role_access_control`'s
  `AdminGuard`; non-admin attempts are refused and audited.
- A role change can only move between `reception_admin` and `nanuna` (AC-4, EDGE-2); it never mints
  `admin` and never demotes the **last** remaining admin (EDGE-4). The guard serializes on the admin
  **set**: the transaction first locks all admin rows (`SELECT id FROM public.users WHERE role='admin'
  FOR UPDATE`), then counts, then applies — so two admins demoting each other cannot both pass the
  count check and reach zero admins.
- Account is usable only after the invite is accepted and a password set (AC-2); an expired/used
  invite leaves it unusable (EDGE-3).
- Every create and role change writes an `AUDIT_LOG` permission event with actor=admin and, for role
  change, **before/after** role (D-3, §M+2). Passwords are never logged.

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.users` | (existing) | Created by `us_mother_signup`; staff rows created here via the trigger; `role` updated on change. |
| `public.audit_log` | (existing) | Appended with `staff.account_created`, `staff.password_set`, `staff.role_changed`. |
| `auth.users` | (managed) | Supabase-owned; `inviteUserByEmail` creates the row; `app_metadata.role` set server-side. |

### New / modified columns

No new columns. One **enum value** added:

| Type | Change | Notes |
|---|---|---|
| `user_role` (enum) | add value `'admin'` | now `{mother, reception_admin, nanuna, admin}`; resolves spec Q-3 (distinct role). |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| users | email | unique (exists) | email uniqueness across all roles (EDGE-1) — reused from `us_mother_signup` |
| users | role (partial: `WHERE role = 'admin'`) | btree | cheap last-admin count for the EDGE-4 guard |

### Migration steps

1. `ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'admin';` — note: `ADD VALUE` cannot run inside a
   txn block with some PG versions and is **not** transactionally reversible; rollback is a
   type-rebuild (documented; low risk for a forward-only enum add).
2. Partial index `WHERE role = 'admin'` on `public.users(role)` — reversible: `DROP INDEX`.
3. RLS on `public.users`: add an **admin policy** — `role='admin'` (from JWT `app_metadata`) may
   `SELECT`/`UPDATE role` on staff rows, on top of the own-row policy from `us_mother_signup`;
   service-role bypass for the invite flow. — reversible: drop the added policies.
4. Supabase config (not a migration): invite email template + redirect = `/staff/accept/:token`;
   custom SMTP = Resend (already set). — reversible via dashboard.

## Test Charter

### Happy path
- Admin creates a `reception_admin` with a new email ⇒ `auth.users` (unconfirmed) created,
  `public.users` row via trigger with `role=reception_admin`, invite email enqueued via Resend,
  `AUDIT_LOG staff.account_created` (actor=admin, target id+role), result `invited`, list shows
  `invite_pending`. (AC-1)
- Admin creates a `nanuna` ⇒ same with `role=nanuna`. (AC-1)
- Invitee follows the invite link, sets an ≥8-char password ⇒ account usable, `AUDIT_LOG
  staff.password_set`, list status flips to `active`. (AC-2)
- Admin changes a staff member `reception_admin → nanuna` ⇒ `users.role` + `app_metadata.role`
  updated, `AUDIT_LOG staff.role_changed` with before/after. (AC-4)

### Boundary / edge cases
- Set-password exactly 8 chars passes; 7 rejected with a field error. (AC-2, inherited D-4)
- Email case/whitespace: `Staff@X.com ` vs `staff@x.com` treated as the same for uniqueness. (EDGE-1)
- Last-admin guard: changing the role of the only `admin` (or the acting admin's own role toward an
  operator role) is blocked with `last_admin_protected`; the row is unchanged. (EDGE-4)
- **Last-admin guard under concurrency — cross-demotion (mandatory parallel-transaction test):** with
  exactly two admins A and B seeded, run **two real concurrent transactions** — one demoting A to an
  operator role, the other demoting B to an operator role — at the same time. Assert that **at least
  one admin always remains** (`count(role='admin') ≥ 1` after both settle): exactly one demotion
  commits with `role_changed` and the other is rejected with `last_admin_protected` (or blocks then
  re-reads the reduced set and rejects). The org must **never** reach zero admins. This exercises the
  admin-**set** lock, not two demotions of the same target. (EDGE-4 / D-5 / RISK-2)
- Re-issue invite for a pending staff member ⇒ fresh invite token, prior link invalidated. (EDGE-3 re-issue)

### Failure modes
- Create with an email already in `USERS` (mother or staff) ⇒ `email_in_use`, no second row. (EDGE-1)
- Create or change-role requesting `mother`/`admin`/unknown role ⇒ rejected at the Zod schema /
  server (EDGE-2); no row created/modified.
- **Authorization:** a `reception_admin`, `nanuna`, or `mother` attempts create or role-change ⇒
  refused (403) by `AdminGuard`, no `USERS` change, denied attempt audited (AC-3, via
  `us_role_access_control` AC-6).
- Invite link expired/already used ⇒ `invite_expired_or_used`; account stays unusable. (EDGE-3)
- Role change for a non-existent staff id ⇒ `not_found`, no audit mutation.
- Password never appears in logs or `AUDIT_LOG` (redaction assertion). (D-2/D-3, §M+2)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase Auth admin API | real (local `supabase start`) | inviteUserByEmail / verifyOtp(invite) / set password against local stack |
| Resend (SMTP) | stub / contract | assert invite email enqueued via local inbucket SMTP |
| `handle_new_user` trigger | real | staff `public.users` row appears with the server-set role |
| `us_role_access_control` AdminGuard | real (integration) | non-admin create/role-change returns 403 + audited |
| Postgres admin-set lock | real (parallel txns) | EDGE-4 last-admin guard locks the **admin set** (`SELECT id … WHERE role='admin' FOR UPDATE`); the cross-demotion test (A↔B) must show at least one admin always remains |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- The `role` claim (authz — minting operator accounts is a permission-granting act), staff
  credentials (invite/set-password), staff email (PII), the admin elevation itself.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Privilege escalation — non-admin mints/promotes accounts | med | high | `AdminGuard` (role=admin) on every create/role-change (AC-3); `role` set server-side only; client cannot pass `admin` (EDGE-2) |
| Self-escalation to `admin` via role change | low | high | Role-change schema only permits `{reception_admin, nanuna}`; `admin` is never mintable by this flow |
| Last-admin lockout (loss of staff management) | low | med | EDGE-4 guard locks the **admin set** (`SELECT id … WHERE role='admin' FOR UPDATE`) before count+demote, so even concurrent cross-demotions cannot drop admin count to zero |
| Admin learns/sets staff password | low | med | Invite flow — invitee sets the password; admin never types it (D-2) |
| Invite-link interception / replay | low | med | Single-use, TTL'd invite token, HTTPS-only (Supabase invite semantics) |
| Account enumeration via create-staff error | low | low | Admin-only endpoint (already authenticated as admin); explicit `email_in_use` is acceptable to a trusted admin |
| Password leakage in logs/audit | low | high | Password never logged or written to `AUDIT_LOG` (D-2/D-3) |

### Controls required
- `AdminGuard` (role=admin) on create-staff, change-role, and the staff list (`us_role_access_control`).
- Service-role key server-side only; `role` written only server-side into `app_metadata` + `public.users`.
- Role-change input constrained to operator roles; last-admin guard serializes on the admin set
  (`SELECT id … WHERE role='admin' FOR UPDATE`) before counting and demoting.
- Audit every create/role-change (before/after) per §M+2; redact passwords.

## Risks

### RISK-1 (low): Enum `ADD VALUE` is not transactionally reversible
`ALTER TYPE … ADD VALUE` is forward-only on some PG versions and can't always run inside a txn block.
Blast radius: a botched migration needs a type rebuild. Mitigation: run it as its own migration step,
`IF NOT EXISTS`; document the rebuild rollback. Non-blocking (verdict ready).

### RISK-2 (resolved — mitigated): Last-admin guard correctness under concurrency
**No longer an open risk.** The earlier design locked only the *target* row, which did **not** serialize
the cross-demotion race (A demotes B while B demotes A lock different rows, never block, both read
count=2, both commit → zero admins — design-review F-1). The guard now serializes on the admin **set**:
the transaction first takes `SELECT id FROM public.users WHERE role='admin' FOR UPDATE` (locking every
admin row), then counts, then demotes — so concurrent admin-touching writes contend on overlapping
locks and serialize; the second re-reads the reduced set and is rejected. The mandatory
cross-demotion parallel-transaction test (Test Charter) asserts at least one admin always remains.
Acceptable alternative: SERIALIZABLE + retry (as in `us_mother_login`). The **exact** rule (block
self-demotion vs require a second admin) remains spec Q-2 → Security/product; the design ships the
conservative "never drop to zero admins" floor.

### RISK-3 (med): Domain/spec deviation — `admin` as a distinct role; no `EMAIL_VERIFICATION_TOKENS`
Spec Q-3 left admin-elevation modeling open; this design makes `admin` a **distinct enum role** (per
the locked architecture and the §3 note already added 2026-06-26). Invite tokens are Supabase-managed
(inherited `us_mother_signup` D-4 / RISK-2), so no `EMAIL_VERIFICATION_TOKENS` table. Blast radius:
the §3 enum + the authz matrix in `us_role_access_control`. Mitigation: already reflected in §3;
recommend the shared §M reconciliation note. Non-blocking.

## Non-Functional Requirements
- **NFR-1**: Create-staff p95 < 600ms excluding email send (admin API call + one insert via trigger).
- **NFR-2**: Invite link TTL per Supabase invite config; single-use.
- **NFR-3**: Role-change is atomic (single transaction) and always audited before/after.

## Dependencies
- **DEP-1**: `us_mother_signup` merged — `public.users`, `audit_log`, the `user_role` enum, the
  `handle_new_user` trigger, and Supabase Auth + Resend SMTP config.
- **DEP-2**: `us_role_access_control` provides the `AdminGuard` (role=admin) enforcing AC-3 and the
  audited-denial of unauthorized attempts. This story's AC-3 leans on it (OOS-3 in the spec).
- **DEP-3**: Supabase invite email template + `/staff/accept/:token` redirect configured; Resend
  sending domain verified.

## Decisions Log

### D-1: Admin elevation modeling — distinct enum role (answers spec Q-3)
**Chosen: `admin` as a 4th `user_role` enum value**
Rationale: matches the locked architecture (role enum = {mother, reception_admin, nanuna, admin}) and
the §3 note added 2026-06-26; a distinct role makes the JWT `app_metadata.role` and the
`us_role_access_control` matrix unambiguous, and lets RLS key the admin policy off a single claim.
Considered and rejected: a boolean `is_admin` flag on `public.users` (two sources of truth for
privilege — the flag and the role — and a clumsier JWT/RLS story); a separate "owner" role beyond the
canonical set (spec D-1 already rejected this).

### D-2 (inherited): Credential establishment — admin provisions, invitee sets password
**Chosen: `auth.admin.inviteUserByEmail` + invitee set-password (Supabase invite flow)**
Rationale (spec D-2): staff are provisioned, never self-signed-up; the admin never types the password.
Considered and rejected: admin sets a temp password and shares it (admin learns the credential); open
staff self-signup (contradicts §3).

### D-3 (inherited): Audit creation + role changes with before/after
**Chosen: audit every create + role change (before/after, actor=admin)**
Rationale (spec D-3, §M+2): account creation and role changes are permission events. Considered and
rejected: audit creation only (role changes are exactly the permission events §M+2 targets).

### D-4: Authorization delegated to `us_role_access_control`
**Chosen: rely on the central `AdminGuard`, do not re-implement the check here**
Rationale (spec OOS-3, D-3 of `us_role_access_control`): one enforcement contract, not per-endpoint
ad-hoc checks. Considered and rejected: a local admin check in this module (duplicates the spine, risks
drift).

### D-5: Last-admin guard — never drop to zero admins, serialized on the admin SET
**Chosen: block any role change that would leave zero `admin` users; lock the whole admin set
(`SELECT id FROM public.users WHERE role='admin' FOR UPDATE`) before count + demote**
Rationale (spec EDGE-4): prevents locking the org out of staff management. The lock must cover the
**invariant** (the admin set), not one arbitrary row — locking only the *target* row defeats the
cross-demotion race (A demotes B while B demotes A lock different rows, never block, both pass the
count check, both commit → zero admins; design-review F-1). Locking every admin row forces concurrent
admin-touching transactions to contend on overlapping locks and serialize; the second one re-reads the
reduced set and is rejected. The finer rule (self-demotion vs second-admin requirement) is spec Q-2 →
Security/product.
Considered and rejected:
- **Lock only the target row** (the original design) — does not serialize the cross-demotion race;
  demonstrably reaches zero admins (F-1). Rejected.
- **No guard / app-level count without a lock** — racy; lockout risk.
- **SERIALIZABLE isolation + retry on serialization failure** — correct and consistent with
  `us_mother_login`; viable acceptable alternative, but rejected as *primary* because it forces a retry
  loop on every role change rather than serializing only the rare admin-touching writes. Kept on record
  as the fallback if `FOR UPDATE` lock contention ever proves problematic.
- **Deferred constraint / commit-time trigger re-counting `role='admin'`** — also enforces the floor at
  the data boundary; heavier to maintain, kept as a future option.

## Challenges back to BA
(none — verdict: ready. Carried-forward, non-blocking: Q-1 staff deactivation/offboarding → follow-up
story (no disable path here); Q-2 exact last-admin rule → Security/product (design ships the
conservative "never zero admins"); Q-3 admin modeling → **resolved** as a distinct enum role (D-1).)
