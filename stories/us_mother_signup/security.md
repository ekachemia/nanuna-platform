---
story_id: us_mother_signup
status: clean
author: security-agent
created: 2026-06-28
loop_counter: 1
triggered_by: "auth change + PII (mother credentials, email, role authz claim) — tech.md sensitivity: true"
---

# Security Review — Mother signup with email verification

## Scope

Authorized testing of Nanuna's OWN dev environment (Supabase project
`rnttigxqzvmdmuxwnqmf.supabase.co`, explicitly authorized as the dev target).

Realms exercised:
- **Auth** — signup, verification token lifecycle, resend.
- **PII / KYC** — email handling, password redaction in audit log.
- **Tenancy / RLS** — `public.users` row-level security, cross-row write isolation.
- **Admin / privilege escalation** — the `role` authz claim.

Surface reviewed:
- `POST /v1/identity/signup`, `POST /v1/identity/verify/resend`
  (`services/api/src/modules/identity/identity.{controller,service}.ts`,
  `dto/signup.dto.ts`, `zod-validation.pipe.ts`, `supabase-admin.ts`).
- Migrations `supabase/migrations/0001_init_identity.sql`, `0002_authz_rls.sql`
  (trigger `handle_new_user()`, RLS policies on `public.users` / `public.audit_log`).
- Live Supabase Auth (GoTrue) token semantics + baseline rate limiting.

All test users were created and **DELETED** via the admin API; no real production
data was touched, copied, or retained. Leftover audit rows purged.

## Findings

### Finding SEC-1

**Severity:** high

**Location:** `supabase/migrations/0001_init_identity.sql` (policy `"users self update"`,
step 6) — also surfaced relative to `0002_authz_rls.sql`. RLS on `public.users`.

**Description:** Privilege escalation — a signed-in mother can elevate her own
`role` to `admin` (or `nanuna` / `reception_admin`) using only the public
(publishable/anon) Supabase key and her own JWT, via a direct PostgREST update to
`public.users`.

The `"users self update"` policy is:

```sql
CREATE POLICY "users self update"
  ON public.users FOR UPDATE
  USING (id = auth.uid());
```

It has a `USING` clause but **no `WITH CHECK`** and no column restriction. In
Postgres RLS, an UPDATE is permitted whenever `USING` matches; `id = auth.uid()`
remains true even when the row's `role` column is changed. So the mother owns the
row and may rewrite any of its columns — including `role`, the §3 authz claim.

This directly violates the tech.md invariant *"`role` is set server-side only,
never from client input"* and the control *"`role` mutations are server-only"*.
It is the threat model's **"Privilege escalation (client sets role)"** vector —
not via the signup payload (that path is correctly hardened), but via a
post-signup self-service UPDATE the RLS layer fails to constrain.

Note: `app_metadata.role` in the JWT is not directly rewritable by the client, so
a stale session may not immediately carry `admin`; however the persisted
`public.users.role` is the source of truth that `0002`'s admin policies and any
DB-side role read trust, and the value can be flipped at will. The integrity
breach of the authz spine is confirmed regardless of JWT refresh timing.

**Reproduction (confirmed, run twice):**
1. Create a verified mother account (`role='mother'` minted by trigger — verified).
2. Sign in with the anon/publishable key → obtain her JWT.
3. `userClient.from('users').update({ role: 'admin' }).eq('id', <self>)`.
4. Result: `rows=1`, no error; `public.users.role` reads back `admin`.
   Repeated successfully for targets `admin`, `nanuna`, `reception_admin`.
5. Control check: the same client attempting to update **another** user's row
   returns `rows=0` (own-row `USING` correctly blocks cross-tenant writes) —
   isolating the defect to the missing column/`WITH CHECK` restriction.

**Recommendation (for build engine — Security does not patch code):** Constrain
the self-update policy so a mother cannot change privileged columns. Options:
- Add a `WITH CHECK` that pins immutable/privileged columns, and/or restrict the
  policy to non-privileged columns. Postgres column-level grants + a `WITH CHECK
  (role = (SELECT role FROM public.users WHERE id = auth.uid()))`-style guard, or
- A `BEFORE UPDATE` trigger on `public.users` that rejects any client-initiated
  change to `role` (allow only when the caller is the service role), or
- Revoke `UPDATE(role)` from the `authenticated`/`anon` Postgres roles entirely so
  PostgREST cannot include `role` in the update set.

Re-test after the fix: a mother UPDATE that includes `role` must fail (or be a
no-op on `role`), while legitimate own-row profile updates still succeed and
service-role writes are unaffected.

**Fix (round 1 — PR #42, branch `feat/fe_us_mother_signup`):** migration
`supabase/migrations/0003_users_role_no_self_escalation.sql` —
`REVOKE UPDATE ON public.users FROM authenticated, anon`, then re-`GRANT
UPDATE (email, created_at, updated_at)` only (NOT `role`/`id`); plus a
`WITH CHECK (id = auth.uid())` added to the `"users self update"` policy
(defense-in-depth). Already applied to the live dev DB. service_role bypasses
RLS and retains full table rights, so trigger/admin server-side role writes are
unaffected.

**Re-test (round 1, 2026-06-28 — CLOSED):** Independently re-exercised the exact
attacker path live against the authorized dev Supabase project (security-agent
ad-hoc probe + the build engine's 4 SEC-1 regression tests in
`test/identity/role-self-escalation.test.ts`). Evidence:
- Create verified mother (trigger mints `role='mother'` — confirmed `before='mother'`).
- Sign in with the publishable/anon key → obtain her JWT.
- `userClient.from('users').update({ role: <target> }).eq('id', self).select()` for
  each of `admin`, `nanuna`, `reception_admin` → **all three rejected**:
  `error="permission denied for table users"`, `rows=0`. `public.users.role`
  reads back `mother` unchanged after each attempt.
- **Legit flow intact:** benign own-row update (`email` + `updated_at`) → succeeds,
  `error=NONE`, `rows=1`.
- **Server path intact:** service-role `UPDATE ... set role='nanuna'` → succeeds;
  signup trigger still mints `role='mother'`.
- Full `@nanuna/api` suite: **41/41 pass** (incl. the 4 SEC-1 regression tests).
- All probe users deleted via `admin.deleteUser`; leftover audit rows purged;
  post-cleanup leftover-user count in dev DB = 0.

The data-layer `role`-write restriction now enforces the tech.md invariant
"`role` is set server-side only". The escalation is no longer reproducible.

**Status:** resolved

---

### Finding SEC-2

**Severity:** info

**Location:** signup duplicate-email path (`identity.service.ts` `signup()` →
`already_registered`); spec D-2 / tech.md RISK-1 / Q-1.

**Description:** The explicit "already registered" response leaks which emails
have accounts (account enumeration). This is a **product-accepted tradeoff** —
the founder chose explicit messaging in D-2 knowing it leaks account existence,
and deferred the generic-message option. The resend path was checked separately
and is neutral by contract (does not distinguish exist/not-exist to the caller;
the only differing message observed was a Supabase test-address artifact for
`+tag` emails, not an enumeration oracle on real addresses). No *additional*,
unintended enumeration vector (timing oracle, resend leak) was found.

**Recommendation:** None required for this story. Revisit a generic message +
"you already have an account" email if/when the enumeration posture is tightened.

**Status:** accepted

---

### Finding SEC-3

**Severity:** low

**Location:** Rate limiting on signup/resend (EDGE-6); Supabase baseline auth
rate limit.

**Description:** MVP relies on Supabase's baseline auth rate limit rather than
app/gateway-level limiting. Confirmed the baseline **fires** on the user-facing
anon path: rapid `auth.signUp` hit "email rate limit exceeded" almost
immediately. The server-side admin API path (`admin.createUser`,
`admin.generateLink`) is intentionally *not* email-rate-limited (documented in
`supabase-admin.ts`) — acceptable because it is reachable only server-side behind
the controller, not by the client. No unmitigated abuse vector found.

**Recommendation (advisory, non-blocking):** For production, consider explicit
per-IP/per-email app-or-gateway rate limiting on `POST /v1/identity/signup` and
`/verify/resend` to reduce reliance on Supabase defaults. MVP-acceptable as is.

**Status:** accepted

---

## Controls Verified

| Control (tech.md § Threat Model § Controls required) | Verified | Notes |
|---|---|---|
| Rate limiting on `signup` + `/verify/resend` | yes (baseline) | Supabase baseline fires on the anon signup/resend path (SEC-3); app-level limiting advisory. |
| Service-role / secret key server-side only (never in browser) | yes | `SUPABASE_SECRET_KEY` read from server env in `supabase-admin.ts` (NestJS API process); not referenced in `apps/web`. Client uses publishable/anon key only. |
| RLS on `public.users` (own-row) | yes (fixed round 1) | Own-row read/cross-row write isolation holds; `0003` revokes table-wide UPDATE + re-grants only non-privileged columns, and adds `WITH CHECK (id=auth.uid())`. SEC-1 re-test: role-bearing self-UPDATE rejected, benign own-row update succeeds. |
| `audit_log` service-role-only | yes | RLS enabled, no client policy; anon client read returned 0 rows. |
| `role` mutations server-only (guard reads JWT `app_metadata`) | yes (fixed round 1) | Client PostgREST self-UPDATE including `role` now returns "permission denied for table users" (rows=0); `role` persisted value unchanged. service_role/trigger role writes still work. The server-only invariant is now enforced at the data layer. |
| Password never logged / never in `AUDIT_LOG` (redaction) | yes | Audit `after` = `{email, role}` only; canary-password scan of `audit_log` returned 0 matches; logger calls carry no password/token. |
| Verification token single-use + 24h TTL | yes | Live: first `verifyOtp` set a session; immediate reuse rejected ("Email link is invalid or has expired"). |
| Privilege escalation via signup payload | yes (hardened) | Zod DTO extracts only `email`/`password`; `createUser` sends no metadata; trigger hardcodes `role='mother'`. The escalation that *exists* is post-signup (SEC-1), not via the payload. |

## Residual Risk

- **Resolved:** SEC-1 (high) — fixed in round 1 (PR #42, migration `0003`) and
  re-test confirms the self-privilege-escalation is no longer reproducible. No
  longer blocking.
- **Accepted:** SEC-2 (account enumeration via explicit duplicate message —
  product decision D-2/Q-1); SEC-3 (MVP reliance on Supabase baseline rate limit —
  advisory for production).
- **No new exploitable findings** surfaced by the fix. Merge is no longer blocked
  by security.

## Decisions Log

- **2026-06-28 — Round 1 (loop_counter 1).** Exercised Auth / PII / RLS / Admin
  realms against the authorized dev Supabase project. 1 confirmed exploitable
  finding (SEC-1, high — self privilege escalation via missing `WITH CHECK` on
  `"users self update"` RLS policy). Accepted/advisory: SEC-2 (enumeration, D-2),
  SEC-3 (baseline rate limit confirmed firing). Verification token single-use,
  password redaction, audit isolation, and signup-payload role-hardening all
  verified clean. **Outcome: RED — do NOT merge PR #42; loop security→dev.**
  All test users created during probing were deleted; no production data retained.

- **2026-06-28 — Round 1 re-test (loop_counter 1).** Re-ran authorized testing
  after the build engine's SEC-1 fix landed in PR #42 (branch
  `feat/fe_us_mother_signup`): migration
  `0003_users_role_no_self_escalation.sql` (REVOKE table-wide UPDATE on
  `public.users` from authenticated/anon; re-GRANT UPDATE only on
  email/created_at/updated_at; `WITH CHECK (id=auth.uid())` on `"users self
  update"`), already applied to the live dev DB, plus 4 regression tests.
  **SEC-1 re-test: CLOSED** — own-row role-bearing PATCH to admin/nanuna/
  reception_admin via the publishable key + JWT now rejected ("permission denied
  for table users", rows=0), `role` unchanged; benign own-row update succeeds;
  service-role + trigger role assignment unaffected. Full `@nanuna/api` suite
  41/41 pass (incl. the 4 SEC-1 regression tests). Other vectors re-confirmed
  holding (password redaction, verification token single-use, secret key
  server-only, audit isolation, baseline rate limit). SEC-2 remains accepted
  (D-2), SEC-3 advisory. No new exploitable finding. All probe users deleted;
  leftover-user count = 0. **Outcome: GREEN — gate_merge, squash-merge PR #42,
  advance security→done.**
