---
story_id: us_mother_signup
services: [identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§4 Onboarding & profiles", "§M Entities & schema", "§M+2 Audit requirements"]
---

# Context Pack — us_mother_signup

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: identity

### Relevant Entities
- **`public.users`** (this story creates it) — app mirror of Supabase `auth.users`.
  - `id uuid PK` = `auth.users.id` (FK, cascade)
  - `email citext UNIQUE` — normalized (trim + lowercase)
  - `role user_role NOT NULL DEFAULT 'mother'` — enum `mother | reception_admin | nanuna`; set server-side only
  - `created_at`, `updated_at timestamptz`
  - `email_verified_at` is **not** stored here — it lives as `auth.users.email_confirmed_at` (Supabase); expose via the `AppUser` read model.
- **`auth.users`** (Supabase-managed, read-only to us) — credentials (hashed password), `email_confirmed_at`, `raw_app_meta_data.role`.
- **`public.audit_log`** (this story creates it; shared/cross-cutting per §M+2) — `actor_user_id`, `action`, `entity`, `entity_id`, `before`, `after` (redacted), `created_at`.

### Relevant Workflows (§4 — Onboarding & profiles)
- Mother self-signup with email + password → unconfirmed `auth.users` + trigger-created `public.users` (`role='mother'`) → verification email via Resend SMTP.
- Email verification (single-use, 24h) → sets `email_confirmed_at` → account becomes usable.
- Resend verification (rotates token).
- Account is unusable until verified (login enforcement lives in `us_mother_login`).

### Invariants That Apply
- Email unique + normalized across `auth.users` and `public.users` (EDGE-1, EDGE-5).
- Every `auth.users` row has a `public.users` row (trigger); shared `id`.
- `role` is server-set only, never from client input; self-signup ⇒ `mother` (§3).
- Password ≥ 8 chars; stored only as a Supabase-managed hash; never logged/audited in plaintext (AC-6, §M+2).
- Account unusable until `email_confirmed_at` set (AC-3).
- Verification token single-use, 24h TTL; reuse/expiry is idempotent (AC-2, EDGE-2/3).
- Audit `user.signup` and `user.email_verified` with redaction (§M+2).
- Tenant spine: `public.users.id = auth.uid()`; RLS own-row reads; role from JWT `app_metadata` (§3).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| identity → Resend | Email provider | Supabase Auth custom SMTP | Verification email physically sent via Resend; token managed by Supabase (D-3). |
| identity ↔ notifications | notifications service | (none in this story) | `us_email_verification` owns booking/receipt emails, not the auth verification email (D-3). |
