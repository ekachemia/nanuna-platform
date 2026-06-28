---
story_id: us_mother_login
status: clean
author: security-agent
created: 2026-06-28
loop_counter: 0
triggered_by: "auth change — login, session/JWT issuance, password reset, account lockout, block-until-verified (tech.md sensitivity: true)"
---

# Security Review — Mother login, session & password reset

## Scope

Reviewed under authorized realm: **Auth** (login, JWT/session issuance, password
reset, account lockout, block-until-verified) — and the **Admin / privilege-escalation**
sanity check on the already-merged role lockdown.

Environment: **local dev** workspace bound to the **live Supabase dev** project
(`services/api/.env`). All testing against Nanuna's own dev services. Every test
user created via the admin API was deleted in teardown (`afterAll` removed all
`secprobe_*` users + their `audit_log` / `login_attempts` rows). No production
target. No third-party system exercised (Resend SMTP only stubbed/observed via
GoTrue's "email sent" path, never delivered).

Surfaces exercised:
- `POST /v1/identity/login` — `IdentityService.login` (services/api/src/modules/identity/identity.service.ts)
- `POST /v1/identity/forgot-password` — `IdentityService.forgotPassword`
- `POST /v1/identity/reset-password` — `IdentityService.resetPassword`
- `public.login_attempts` table + RLS (supabase/migrations/0004_login_attempts.sql)
- Role-escalation lockdown (supabase/migrations/0003_users_role_no_self_escalation.sql) — sanity re-check
- FE bindings: apps/web/lib/identity/login.ts, apps/web/app/(auth)/{login,forgot,reset}/** (PR #44)

Method: existing suite (`pnpm --filter @nanuna/api test`, 58 tests, all green) plus
a dedicated **live adversarial probe** (10 probes) run against the real dev
Supabase Auth/GoTrue, then removed.

## Findings

**No confirmed exploitable findings.** Every threat vector from tech.md
§Threat Model was exercised and the stated control held. Items below are the
design-deferred / advisory carry-forwards (not loopable per scope brief).

### Finding SEC-A1 (advisory — accepted)

**Severity:** low

**Location:** `IdentityService.login` — unknown-email path
(services/api/src/modules/identity/identity.service.ts), tech.md RISK-2.

**Description:** Enumeration-via-response-timing. The unknown-email branch still
calls `signInWithPassword` to keep timing comparable, but the wrong-password
branch additionally takes the `login_attempts` row lock + atomic UPSERT, so a
measurable timing delta could in principle remain. **Response content is fully
anti-enumeration** (identical `{ status: 'invalid_credentials' }` for unknown
email vs wrong password — probe3 confirmed identical shape with no extra keys;
forgot-password identical `{ status: 'reset_email_sent' }` either way — probe4
confirmed byte-identical). Only the timing side-channel is theoretically open.

**Recommendation:** None required for v1. The product-accepted decision (D-2,
identity-wide) is generic copy + neutral forgot-pw; timing hardening is a future
lever (tech.md RISK-2 / Q-1). GoTrue per-IP throttle is the defense-in-depth.

**Status:** accepted (design-deferred per scope brief; not exploitable for content-based enumeration)

### Finding SEC-A2 (advisory — accepted)

**Severity:** low

**Location:** Per-account lockout (tech.md RISK-1 / Q-2).

**Description:** Lockout-as-DoS — an attacker who knows a victim's email can burn
5 failures to lock the victim out for 15 min. Per-account scope (not +IP) is by
design (spec D-1).

**Recommendation:** None required for v1. Auto-unlock (no permanent lock —
probe2 confirmed), reset clears the lock (AC-6), per-account+IP is the documented
Q-2 follow-up. MVP rate-limit reliance is advisory.

**Status:** accepted (auto-unlock bounds blast radius to one account / 15 min)

## Controls Verified

| Control (tech.md § Controls required) | Verified | Notes |
|---|---|---|
| Per-account lockout (atomic) — 5 fails / 15-min auto-unlock | **yes** | probe1: 5 wrong attempts lock the row (`failed_count>=5`, `locked_until` future); 6th attempt **with the correct password** refused as `locked`, lock NOT extended (`locked_until` unchanged); `user.login_locked` audited **exactly once**. EDGE-5 atomic-at-exactly-5 covered by existing `login-lockout-race.test.ts` (real parallel txns). |
| Auto-unlock after window | **yes** | probe2: after `locked_until` lapses, correct password succeeds and resets `failed_count=0`, `locked_until=NULL`. Lazy evaluation, no scheduled job (NFR-2). |
| GoTrue per-IP rate-limit (defense-in-depth) | **yes (config)** | Observed live: GoTrue returned "email rate limit exceeded" / signup throttle during probing — per-IP throttle is active on top of the per-account lock (DEP-2). |
| Service-role key server-side only (never in browser) | **yes** | `SUPABASE_SECRET_KEY` read only in `supabase-admin.ts` (server). No `SUPABASE_SECRET_KEY`/`service_role` in FE source (grep of apps/web excluding .next/node_modules = empty). FE uses only `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` + URL. |
| RLS on `login_attempts` (service-role only) | **yes** | probe9: an authenticated mother's PostgREST `select * from login_attempts` for her own row returns 0 rows. RLS enabled + `REVOKE ALL ... FROM authenticated, anon` (migration 0004). |
| Generic credential-error + neutral forgot-password (no enumeration oracle) | **yes (content)** | probe3: unknown-email == wrong-password (`invalid_credentials`, identical key set). probe4: forgot-pw byte-identical for existing vs unknown. Timing side-channel = SEC-A1 (accepted). |
| Password redaction in all log/audit paths | **yes** | probe8: across login success, login failure, and forgot-password, `audit_log` rows contain neither the plaintext password, the wrong-password value, nor any `password`/`password_hash` key. Confirmed by `signup.test.ts` ac6 too. |
| Block-until-verified before session leak (AC-2) | **yes** | probe5: correct password on an unverified account returns `email_unverified`, no `session`/`accessToken` field present. Gate runs server-side before any GoTrue session is returned. |
| Reset token single-use + 24h TTL + reuse blocked | **yes** | probe6: first valid recovery token → `password_updated`; **same token reused → `expired_or_used`, no password change** (first new pw works, second never applied; completion audited once). probe7: garbage token → `expired_or_used`, no change. TTL is Supabase-managed (24h, DEP-2). |
| Session/JWT handling (no mishandling) | **yes** | Stateless Supabase JWT (3-segment, ES256-signed — `login-realauth.test.ts`); `role` taken from `app_metadata` server-side, never client input. FE never stores tokens in localStorage/cookie/sessionStorage and never console-logs them (grep empty); recovery session exchanged server-side, never held in browser. |
| Privilege escalation — mother cannot self-escalate role | **yes** | Sanity re-check of migration 0003 + `role-self-escalation.test.ts` (4 tests green): anon-PostgREST PATCH of `role` for every privileged target is rejected (`REVOKE UPDATE`, column re-grant excludes `role`, `WITH CHECK id=auth.uid()`); benign own-row update still works; server-side role assignment still works. |
| Forgot-password does not trip the lockout (DoS via reset) | **yes** | probe10: 6 forgot-password calls do not increment `failed_count` or set `locked_until`; subsequent correct login succeeds. |

## Residual Risk

- **Enumeration via response timing (SEC-A1, low):** content is anti-enumeration;
  only a timing side-channel may remain on the unknown-email vs wrong-password
  paths. Product-accepted (D-2); GoTrue per-IP throttle blunts scripted probing.
- **Lockout-as-DoS (SEC-A2, low):** single account, max 15 min, auto-unlocks,
  reset clears it. Per-account+IP scoping is the documented Q-2 future lever.
- Both are within the "accepted / advisory — do NOT loop" set defined for this
  review. Neither is a genuinely-exploitable must-fix.

## Decisions Log

- **2026-06-28 — Round 0 (initial review).** Sensitivity flag `true` (auth change).
  Exercised all 8 tech.md threat vectors against live dev Supabase via the 58-test
  suite + a 10-probe live adversarial run (probe file added, run, and removed;
  all created users deleted in teardown). **Result: GREEN — 0 confirmed
  exploitable findings.** All 12 required controls verified (yes). The only two
  open items (timing enumeration, lockout-DoS) are pre-accepted design deferrals
  flagged advisory by the threat model (RISK-1/RISK-2/Q-2) and explicitly outside
  the loopable set. Frontend PR #44 cleared to merge; advancing security→done.
