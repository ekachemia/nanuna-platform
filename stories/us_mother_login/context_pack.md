---
story_id: us_mother_login
services: [identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§4 Onboarding & profiles", "§M Entities & schema", "§M+2 Audit requirements"]
---

# Context Pack — us_mother_login

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: identity

### Relevant Entities
- **`public.users`** (exists — created by `us_mother_signup`) — app mirror of `auth.users`.
  - `id uuid PK` = `auth.users.id`; `email citext UNIQUE` (normalized); `role user_role` (enum
    `mother | reception_admin | nanuna | admin`); read-only in this story.
- **`auth.users`** (Supabase-managed) — holds the hashed password, `email_confirmed_at` (read for the
  block-until-verified gate, AC-2), and recovery tokens (Supabase-managed; single-use, 24h).
- **`public.login_attempts`** (this story creates it) — per-user lockout counter.
  - `user_id uuid PK` → `public.users.id` (cascade)
  - `failed_count int NOT NULL DEFAULT 0` — consecutive failures since last success/reset
  - `locked_until timestamptz NULL` — future value ⇒ locked; auto-unlocks when `now() > locked_until`
  - `last_failed_at`, `updated_at timestamptz`
  - Service-role only (RLS denies all client access).
- **`public.audit_log`** (exists — created by `us_mother_signup`) — appended here with new actions:
  `user.login_succeeded`, `user.login_failed`, `user.login_locked`, `user.password_reset_requested`,
  `user.password_reset_completed` (password always redacted).

### Relevant Workflows (§4 — Onboarding & profiles, auth portion)
- Mother login: normalize email → check lock → check verified → `signInWithPassword` → on success
  reset counter + issue JWT session (role + `mother_id`=`sub`); on failure increment counter, lock at 5.
- Block-until-verified: refuse sign-in (no session) when `email_confirmed_at IS NULL` (AC-2).
- Account lockout: 5 consecutive fails ⇒ 15-min lock; correct password during the window still refused
  (EDGE-3); auto-unlock with no operator action; success/reset clears the counter (AC-4/AC-6).
- Forgot password: neutral always-`reset_email_sent` (EDGE-1); Supabase recovery token (24h, single-use,
  Resend SMTP), prior unused invalidated.
- Reset: `verifyOtp({type:'recovery'})` → set new password (≥8) → clear lockout (AC-6); expired/used
  token changes nothing (EDGE-2).

### Invariants That Apply
- Email matched normalized (trim + lowercase) for login, lockout, reset (EDGE-4).
- Session issued only when credentials valid AND verified (AC-1/AC-2); session JWT carries
  `role` (app_metadata) + `sub` (= `mother_id`, §3).
- Lockout engages at exactly 5; refuses for 15 min incl. correct password (AC-4/EDGE-3); auto-unlocks.
- Lockout counter updated **atomically** under `SELECT … FOR UPDATE` — concurrent failures cannot skip
  or overshoot the threshold (EDGE-5).
- Success or completed reset clears `failed_count` + `locked_until` (AC-4/AC-6).
- Plaintext password only passed to Supabase; never persisted/logged/audited (D-4, §M+2).
- Reset tokens single-use, 24h; expired/used changes no password (EDGE-2); forgot-password leaks no
  account existence (EDGE-1).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| identity → Supabase Auth | GoTrue | signInWithPassword / resetPasswordForEmail / verifyOtp(recovery) | Owns password hash + recovery tokens; we add the verified-gate + lockout. |
| identity → Resend | Email provider | Supabase Auth custom SMTP | Reset email physically sent via Resend (config from `us_mother_signup`). |
| identity → us_role_access_control | (consumer) | JWT (role + sub) | This story mints the session; `us_role_access_control` consumes role + tenant scope each request. |

## Concurrency / golden races
- None of §M+3.1–3.6 apply here (those govern visit/custody/booking/settlement). The story's
  concurrency concern is **EDGE-5**: the lockout counter must update atomically (real parallel
  transactions, `FOR UPDATE`) — same "enforce atomically, not best-effort in app code" discipline.
