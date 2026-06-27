---
story_id: us_mother_signup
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

# Tech Design — Mother signup with email verification

## Summary

Identity is built on **Supabase Auth (GoTrue)** rather than hand-rolled credentials: Supabase owns
the password hash, the email-verification token, and the session, eliminating the most dangerous
custom code in the system. Our schema adds a thin **`public.users`** mirror (id = `auth.users.id`,
plus `role`) created atomically by a **Postgres trigger** on `auth.users` insert, with `role` also
written to the auth JWT **`app_metadata`** so Postgres RLS and NestJS guards can authorize from the
token (the §3 spine). The verification email is sent through **Resend** by pointing Supabase Auth's
SMTP at it. Key tradeoff: this physically splits the domain's logical `USERS` into
`auth.users` + `public.users` and makes `EMAIL_VERIFICATION_TOKENS` Supabase-managed (a documented
deviation from §M, see D-4 / RISK-2).

## Proposed Approach

- **NestJS `identity` module** exposes the signup/verify/resend endpoints; it calls Supabase via the
  server-side admin client (service-role key) and the public anon client as appropriate.
- **Signup** (`POST /v1/identity/signup`): normalize email (trim + lowercase); pre-check
  `public.users` for an existing email to honor the spec's explicit "already registered" message
  (AC-4, D-2); call Supabase `auth.signUp({ email, password })` with email confirmation required and
  password min length 8 (Supabase project setting). Supabase creates `auth.users` (unconfirmed) and
  sends the verification email via Resend SMTP. Write an `AUDIT_LOG` `user.signup` row (email
  recorded; password never logged).
- **`public.users` mirror** is created by a `SECURITY DEFINER` trigger `handle_new_user()` on
  `auth.users` AFTER INSERT — inserts `{ id, email, role: 'mother' }` and sets
  `raw_app_meta_data.role = 'mother'`. Atomic with the auth insert; no app-side second write to leak.
- **Verify** (the verification-result screen): the emailed link carries a Supabase `token_hash`; the
  app calls `auth.verifyOtp({ type: 'signup', token_hash })`, which sets `auth.users.email_confirmed_at`.
  A Supabase **auth hook / webhook** (`user.confirmed`) writes `AUDIT_LOG` `user.email_verified`.
  Single-use + 24h TTL are Supabase token semantics (configured TTL = 24h).
- **Resend** (`POST /v1/identity/verify/resend`): call Supabase `auth.resend({ type: 'signup', email })`,
  which rotates the token (prior link invalidated). Rate-limited.
- **Login-until-verified** (AC-3): enforced where login lives (`us_mother_login`) by rejecting
  sign-in when `email_confirmed_at IS NULL`; the **invariant** is established here (account unusable
  until confirmed). Stated in Invariants; not an endpoint of this story.
- **Drizzle** models `public.users` + `audit_log`; the trigger, RLS policies, and the `role` enum are
  emitted as SQL into `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/identity/signup
export const SignupRequest = z.object({
  email: z.string().email().transform((e) => e.trim().toLowerCase()),
  password: z.string().min(8),
});
export type SignupRequest = z.infer<typeof SignupRequest>;

// 202 Accepted — neutral by default; `already_registered` only when spec D-2 explicit mode is on
export interface SignupResponse {
  status: 'verification_sent' | 'already_registered';
}

// POST /v1/identity/verify/resend
export const ResendVerificationRequest = z.object({
  email: z.string().email().transform((e) => e.trim().toLowerCase()),
});
export interface ResendVerificationResponse { status: 'verification_sent'; }

// Verification is completed client-side against Supabase with the emailed token_hash:
export interface VerifyOtpParams { type: 'signup'; token_hash: string; }
export interface VerifyResult { status: 'verified' | 'expired' | 'invalid' | 'already_verified'; }

// Canonical app user (read model), role drives §3 authz
export interface AppUser {
  id: string;                 // uuid === auth.users.id
  email: string;              // normalized, unique
  role: 'mother' | 'reception_admin' | 'nanuna';
  emailVerifiedAt: string | null; // mirrors auth.users.email_confirmed_at
  createdAt: string;
}
```

### Invariants

- Email is unique and stored normalized (trim + lowercase) across `auth.users` and `public.users`.
- A `public.users` row exists for every `auth.users` row (trigger guarantee); `id` is shared.
- `role` is set **server-side only** (trigger / service role), never from client input; self-signup ⇒ `role = 'mother'`.
- Password is min 8 chars and only ever stored as a Supabase-managed hash (AC-6) — never persisted or logged in plaintext.
- An account is **unusable until `email_confirmed_at` is set** (AC-3) — login enforces this in `us_mother_login`.
- Verification token is single-use with a 24h TTL; opening a used/expired link is idempotent (no state change; AC-2/EDGE-2/EDGE-3).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.users` | add | App mirror of `auth.users`; holds `role` + app profile fields. `id` = `auth.users.id`. |
| `public.audit_log` | add | Shared cross-cutting audit table (§M+2); first needed here. |
| `auth.users` | (managed) | Supabase-owned; we do not alter it — only trigger off it. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| users | id | uuid | no | — | PK; FK → `auth.users.id` ON DELETE CASCADE |
| users | email | citext | no | — | unique; normalized |
| users | role | user_role (enum) | no | `'mother'` | enum: mother, reception_admin, nanuna |
| users | created_at | timestamptz | no | now() | |
| users | updated_at | timestamptz | no | now() | |
| audit_log | id | uuid | no | gen_random_uuid() | PK |
| audit_log | actor_user_id | uuid | yes | — | nullable (pre-auth events) |
| audit_log | action | text | no | — | e.g. `user.signup`, `user.email_verified` |
| audit_log | entity | text | no | — | e.g. `users` |
| audit_log | entity_id | uuid | yes | — | |
| audit_log | before | jsonb | yes | — | redacted (no passwords/tokens) |
| audit_log | after | jsonb | yes | — | redacted |
| audit_log | created_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| users | email | unique | enforce email uniqueness (EDGE-1) + lookup |
| audit_log | (entity, entity_id) | btree | audit lookups by subject |
| audit_log | created_at | btree | time-ordered audit scans |

### Migration steps

1. `CREATE EXTENSION IF NOT EXISTS citext;` — reversible: drop extension (only if unused).
2. `CREATE TYPE user_role AS ENUM ('mother','reception_admin','nanuna');` — reversible: `DROP TYPE`.
3. `CREATE TABLE public.users (...)` with FK to `auth.users` + unique email — reversible: `DROP TABLE`.
4. `CREATE TABLE public.audit_log (...)` — reversible: `DROP TABLE`.
5. `CREATE FUNCTION handle_new_user() ... SECURITY DEFINER` + `CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users` — reversible: drop trigger + function.
6. Enable RLS on `public.users`: policy `select/update own row (id = auth.uid())`; service role bypass. `audit_log`: no client access (service-role only). — reversible: disable RLS / drop policies.
7. Supabase project config (not a migration): email confirmation required, password min length 8, verification token TTL 24h, custom SMTP = Resend. — reversible via dashboard.

## Test Charter

### Happy path
- Signup with a new, valid email + ≥8-char password ⇒ `auth.users` (unconfirmed) created, `public.users` row auto-created with `role='mother'`, verification email enqueued via Resend, `AUDIT_LOG user.signup` written, response `verification_sent`. (AC-1)
- Opening a valid, unexpired verification link ⇒ `email_confirmed_at` set, `AUDIT_LOG user.email_verified` written, result `verified`. (AC-2)
- Resend on an unverified account ⇒ new token issued, prior link invalidated, new email sent. (AC-5)

### Boundary / edge cases
- Email normalization: `M@Example.com ` and `m@example.com` treated as the same for uniqueness + verification. (EDGE-5)
- Password exactly 8 chars passes; 7 chars rejected with a field error. (D-4, AC-1)
- Expired (>24h) link ⇒ result `expired`, account stays unconfirmed, no state change. (EDGE-2)
- Reused/already-used link ⇒ result `already_verified` (idempotent), no re-write of `email_confirmed_at`. (EDGE-3)
- Invalid/tampered token ⇒ result `invalid`; nothing revealed or changed. (EDGE-4)

### Failure modes
- Duplicate email (already registered) ⇒ explicit `already_registered` per D-2 (AC-4); no second `auth.users`/`public.users` row.
- Concurrent signups, same email ⇒ exactly one row created (unique constraint), the loser gets the AC-4 path. (EDGE-1) — **concurrency test with real parallel transactions.**
- Resend / signup abuse ⇒ rate limiting kicks in (EDGE-6).
- Password never appears in logs or `AUDIT_LOG` (redaction assertion). (AC-6, §M+2)
- Login attempt on an unconfirmed account is refused (invariant; full test owned by `us_mother_login`).

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Supabase Auth (GoTrue) | real (local `supabase start`) | signUp / verifyOtp / resend against local stack |
| Resend (SMTP) | stub / contract | assert email enqueued; don't hit Resend in tests (capture via local inbucket SMTP that `supabase start` provides) |
| Postgres trigger | real | `public.users` row appears after `auth.users` insert |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Mother credentials (password — Supabase-hashed), email (PII), verification tokens, the `role` claim (authz).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Account enumeration via explicit duplicate-email message (D-2/Q-1) | med | med | Rate-limit signup; monitor; revisit generic message in Security review |
| Credential stuffing / brute force | med | high | Supabase auth rate limiting; account lockout delivered in `us_mother_login` |
| Verification-link interception / replay | low | med | Single-use, 24h TTL, HTTPS-only links (Supabase token semantics) |
| Email bombing via signup/resend | med | low | Rate-limit signup + resend per email/IP (EDGE-6) |
| Privilege escalation (client sets role) | low | high | `role` set only server-side (trigger/service role); never from `user_metadata`; only `app_metadata` |
| Password leakage in logs/audit | low | high | Redact: password never logged or written to `AUDIT_LOG` |

### Controls required
- Rate limiting on `POST /v1/identity/signup` and `/verify/resend`.
- Service-role key server-side only (never shipped to the browser).
- RLS on `public.users` (own-row); `audit_log` service-role-only.
- `role` mutations are server-only; verified via guard reading JWT `app_metadata`.

## Risks

### RISK-1 (med): Account enumeration vs explicit duplicate message
Spec D-2 chose an explicit "already registered" message, which leaks which emails have accounts —
sharper given child/health data downstream. Blast radius: privacy. Mitigation: rate-limit + monitor;
Security stage (Q-1) decides whether to switch to a generic message + "you already have an account" email.

### RISK-2 (med): Domain-doc deviation — split USERS + Supabase-managed tokens
§M models a single `USERS` table with `password_hash` and an `EMAIL_VERIFICATION_TOKENS` table.
This design realizes `USERS` as `auth.users` (Supabase) + `public.users` (ours) and drops
`EMAIL_VERIFICATION_TOKENS` (Supabase manages verification tokens). Blast radius: every identity-
adjacent story + the §M schema. Mitigation: documented here (D-3/D-4); recommend a human-approved
`business_logic.md` note reconciling §M with the Supabase split (non-blocking for this story).

## Non-Functional Requirements
- **NFR-1**: Signup endpoint p95 < 500ms excluding email send (email is async via SMTP).
- **NFR-2**: Verification link valid 24h; token single-use.

## Dependencies
- **DEP-1**: Supabase project config (email confirmation on, password min 8, token TTL 24h, custom SMTP = Resend) must be set in the environment before this works end-to-end.
- **DEP-2**: `citext` extension + `user_role` enum migrations run before `public.users`.
- **DEP-3**: Resend account + verified sending domain (the `notifications`/Resend stack decision).

## Decisions Log

### D-1: Authentication mechanism
**Chosen: Supabase Auth (managed)**
Rationale (per human): selected "Supabase Auth (managed) (Recommended)" — most secure + fastest, uses the chosen platform; no hand-rolled crypto.
Considered and rejected: Custom NestJS+Drizzle auth (more code, we own all security); Hybrid (more moving parts).

### D-2: App user + role mirror
**Chosen: `public.users` via DB trigger + role in `app_metadata`**
Rationale (per human): selected the trigger pattern — atomic, no app-side race, RLS-ready for §3.
Considered and rejected: app-side insert (orphan risk); role-only-in-metadata (no home for app data).

### D-3: Verification email routing
**Chosen: Supabase Auth + Resend SMTP**
Rationale (per human): selected "Supabase Auth + Resend SMTP (Recommended)" — simplest correct path; email physically via Resend, token managed by Supabase.
Considered and rejected: disable Supabase emails → our webhook → notifications (more wiring).
Note: `us_email_verification` (notifications) therefore owns booking/receipt emails, not the auth verification email — cross-story boundary clarified.

### D-4: Domain deviation (USERS / EMAIL_VERIFICATION_TOKENS)
**Chosen: accept the Supabase split; flag for domain-doc reconciliation**
Rationale: follows from D-1; `EMAIL_VERIFICATION_TOKENS` is Supabase-managed. Recommend a future human-approved note in `business_logic.md` §M. Non-blocking (verdict stays ready).

## Challenges back to BA
(none — verdict: ready. Open Questions Q-1 (enumeration, → Security) and the `admin`-role-vs-§3
question raised by `us_staff_accounts`/`us_role_access_control` are carried forward, not blocking this story.)
