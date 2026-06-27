---
story_id: us_staff_accounts
services: [identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§2 Glossary", "§3 Roles & multi-tenancy", "§4 Onboarding & profiles", "§M Entities & schema", "§M+2 Audit requirements"]
---

# Context Pack — us_staff_accounts

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: identity

### Relevant Entities
- **`public.users`** (exists — created by `us_mother_signup`) — staff rows are created here via the
  `handle_new_user` trigger when an invite creates `auth.users`; `role` is updated on a role change.
  - `id uuid PK` = `auth.users.id`; `email citext UNIQUE` (normalized, across all roles);
    `role user_role` — enum extended here to **`mother | reception_admin | nanuna | admin`**.
  - Staff are created with `role ∈ {reception_admin, nanuna}` set server-side only; `admin` is the
    elevated role and is **not** mintable by this flow.
- **`auth.users`** (Supabase-managed) — `inviteUserByEmail` creates the row; `app_metadata.role` set
  server-side; password set by the invitee via the invite link (admin never sees it).
- **`public.audit_log`** (exists — created by `us_mother_signup`) — appended with permission events:
  `staff.account_created`, `staff.password_set`, `staff.role_changed` (role change carries before/after).

### Relevant Workflows (§4 staff onboarding; §2/§3 roles)
- Admin provisions a staff account: validate target role ∈ {reception_admin, nanuna} → check email
  unused (EDGE-1) → `inviteUserByEmail` (role in app_metadata) → trigger mirrors to `public.users` →
  invite emailed via Resend → audit `staff.account_created`.
- Invitee accepts: `verifyOtp({type:'invite'})` → set password (≥8) → account usable → audit
  `staff.password_set`. Expired/used invite ⇒ unusable (EDGE-3); admin re-issues.
- Admin changes role (reception_admin ↔ nanuna): lock the admin **set**
  (`SELECT id FROM public.users WHERE role='admin' FOR UPDATE`) → count → last-admin guard (EDGE-4,
  reject if change drops admins below 1) → update `users.role` + `app_metadata.role` → audit
  `staff.role_changed` (before/after).
- Authorization ("only an admin", AC-3) is enforced by `us_role_access_control`'s `AdminGuard`; this
  story relies on it and does not re-implement it.

### Invariants That Apply
- Staff `role` set server-side only, never admin-typed; only `{reception_admin, nanuna}` mintable
  (EDGE-2); `admin` not minted/promoted by this flow.
- Email unique, case-insensitive, normalized across all roles (EDGE-1) — same index as `us_mother_signup`.
- Admin never learns the staff password; invitee sets it via the invite link (D-2).
- Only `role=admin` may create staff / change roles (AC-3) — central guard; non-admin attempts refused + audited.
- Role change moves only between `reception_admin` and `nanuna`; never mints `admin`; never demotes the
  last `admin` (EDGE-4). Serialized on the admin **set**: lock all admin rows
  (`SELECT id … WHERE role='admin' FOR UPDATE`), then count, then demote — so concurrent cross-demotions
  cannot both reach zero admins.
- Account usable only after invite accepted + password set (AC-2); expired/used invite leaves it unusable (EDGE-3).
- Audit every create + role change (before/after, actor=admin, §M+2); passwords never logged.

### Schema delta this story makes
- `ALTER TYPE user_role ADD VALUE 'admin'` (resolves spec Q-3 — distinct role, not a flag).
- Partial index `users(role) WHERE role='admin'` for the last-admin count.
- RLS admin policy on `public.users` (admin may read/update staff rows) on top of the own-row policy.

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| identity → Supabase Auth admin | GoTrue admin API | inviteUserByEmail / verifyOtp(invite) | Creates staff `auth.users`; role server-set into app_metadata. |
| identity → Resend | Email provider | Supabase Auth custom SMTP | Invite email physically via Resend (config from `us_mother_signup`). |
| identity → us_role_access_control | (consumer) | `AdminGuard` (role=admin) | Enforces AC-3; non-admin attempts refused + audited there (AC-6). |

## Concurrency / golden races
- None of §M+3.1–3.6 apply. The story's concurrency concern is **EDGE-4**: the last-admin guard must
  serialize on the admin **set** — lock all admin rows first
  (`SELECT id FROM public.users WHERE role='admin' FOR UPDATE`), then count, then demote — so the
  cross-demotion race (admin A demoting B while B demotes A) cannot leave zero admins. Locking only the
  target row is insufficient (it lets the two transactions lock different rows and never block). The
  mandatory test runs **real parallel transactions** demoting A and B concurrently and asserts at least
  one admin always remains. (Acceptable alternative: SERIALIZABLE + retry, as in `us_mother_login`.)
