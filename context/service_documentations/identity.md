---
service: identity
title: Identity
owned_phases:
  - "§4 — Onboarding & profiles (auth portion)"
status: active
---

# Identity

## Summary
Authentication and the canonical account + role for every actor: mothers (self-service) and staff
(`reception_admin`, `nanuna`). Handles email/password signup, email verification, login, sessions,
and role resolution. **Foundational** — every other service depends on it to answer "who is the
authenticated user and what is their role" (§3). It does **not** own child profiles (→ profiles)
or wallets (→ payments).

## Entities owned (this service is source-of-truth)

- `USERS`
- `EMAIL_VERIFICATION_TOKENS`

## Entities read from other services

- _(none in v1)_

## Workflows supported

<!-- auto-managed: append-only -->
- Mother email/password signup + email verification (unverified → verified), login blocked until verified (us_mother_signup)
- Mother login, session & password reset; temp lockout after 5 fails for 15 min (us_mother_login)
- Staff account provisioning by an admin (reception_admin, nanuna); invite/set-password, not self-signup (us_staff_accounts)
- Role-based access control: role + mother_id tenant scoping on every request; prevents cross-tenant leakage / IDOR (us_role_access_control)
- Auth realized on **Supabase Auth (GoTrue)**: `public.users` mirror created by a trigger on `auth.users` insert; `role` in JWT `app_metadata` for RLS + guards; verification email via Resend SMTP; shared `audit_log` introduced (tech: us_mother_signup)
- Login via Supabase `signInWithPassword`; block-until-verified + per-account lockout (5 fails/15-min auto-unlock) via a `login_attempts` counter table updated atomically under a row lock; password reset via Supabase recovery tokens (single-use, 24h, Resend SMTP) clears the lockout; login/lockout/reset audited (tech: us_mother_login)
- Staff provisioning via Supabase admin invite (`inviteUserByEmail`); role set server-side into `app_metadata`+`public.users`; `user_role` enum extended with `admin` (4th role); role change with last-admin guard under a row lock; create/role-change audited before/after (tech: us_staff_accounts)
- Authz spine: two-layer enforcement — NestJS `JwtAuthGuard`/`RolesGuard`/`AdminGuard` + session-derived `mother_id` tenant-scope helper, backstopped by Postgres RLS policy templates (same role matrix); 401-before-authz, foreign==missing (anti-IDOR), denials audited as `access.denied` (tech: us_role_access_control)

## Related epics

<!-- auto-managed: append-only -->
- epic_accounts_identity
- us_mother_signup
- us_mother_login
- us_staff_accounts
- us_role_access_control
- us_mother_signup — tech design: stories/us_mother_signup/tech.md (Supabase Auth + public.users + audit_log)
- us_mother_login — tech design: stories/us_mother_login/tech.md (signInWithPassword + login_attempts lockout + Supabase recovery-token reset)
- us_staff_accounts — tech design: stories/us_staff_accounts/tech.md (admin invite provisioning + `admin` enum role + last-admin guard)
- us_role_access_control — tech design: stories/us_role_access_control/tech.md (JWT guards + tenant-scope helper + Postgres RLS backstop)

## Public API surface

```
POST /v1/identity/signup            # create unverified mother account + issue verification token
GET  /v1/identity/verify/:token     # verify email (single-use, 24h TTL)
POST /v1/identity/verify/resend     # resend verification email (invalidates prior unused tokens)
POST /v1/identity/login             # refused until email verified
```

Brief notes: passwords stored as salted hash (bcrypt/argon2); email is case-insensitive unique;
signup + verification write `AUDIT_LOG` security events (§M+2); rate-limit signup/resend.

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `identity.user.signed_up` | New unverified mother account created | `user_id`, `email` |
| `identity.user.email_verified` | Verification link consumed | `user_id` |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| _(none in v1)_ | | |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: identity
