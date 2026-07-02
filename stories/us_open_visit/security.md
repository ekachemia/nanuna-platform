---
story_id: us_open_visit
status: clean
author: security-agent
created: 2026-07-02
loop_counter: 0
triggered_by: "money / VISIT spine — opens the tab everything is charged to; operator-authz boundary + §M+3.2 golden race (tech.md sensitivity: true)"
---

# Security Review — Open the single visit on arrival

## Scope

Reviewed under authorized realms: **Auth**, **Money / settlement**, **Tenancy / RLS**, **Admin (operator privilege)**.
Environment: **live dev Supabase (Postgres) via services/api/.env** — never production. Migrations 0001–0009 applied.

Surface exercised:
- `POST /v1/billing/visits` (open/reuse the mother's single open visit) — `BillingController.open` → `BillingService.openVisit`.
- `GET /v1/billing/visits/me` (mother reads her own tab) — `BillingController.getOwn` → `BillingService.getOwnOpenVisit`.
- Auth spine: `JwtAuthGuard` + `JwtVerifier` (ES256) + `RolesGuard` (`@Roles('reception_admin','admin')`).
- Data layer: `public.visits` RLS policies + the `visits_one_open_per_mother` partial-unique index (migration 0009).
- Audit: `public.audit_log` `visit.opened` snapshot.

Method: an adversarial probe suite (18 attacks) run against real ES256-signed Supabase tokens through the full guard→verifier stack, plus RLS impersonation (`asAuthenticated`, always-rollback) and raw-SQL constraint attacks. `DB_POOL_MAX=2` to respect the shared 15-conn pooler. All seeded users/visits/audit rows removed in teardown (verified 0 leftover probe rows post-run). The probe file was temporary and has been removed.

## Findings

No confirmed findings. Every threat-model vector was exercised and **refuted** (the control held). None block merge.

<!-- Attacks attempted and the control that defeated each: -->

| Probe | Threat vector (tech.md § Threat Model) | Attack | Outcome |
|---|---|---|---|
| SEC-priv-1/2 | Non-operator opens a visit (privilege escalation) | Real `mother` / `nanuna` token → `POST /visits` | **Blocked** 403 at `RolesGuard`; no write. Refuted. |
| SEC-priv-3 | (over-tight check) | Real `reception_admin` token | **Allowed** as designed — control not over-restrictive. |
| SEC-tamper-1 | Privilege escalation via forged role claim | Mother token with `app_metadata.role` rewritten to `reception_admin`, original sig kept | **Blocked** 401 bad signature (`JwtVerifier`). Refuted. |
| SEC-tamper-2 | `alg:none` downgrade | Unsigned `alg:none` token asserting `reception_admin` | **Blocked** — verifier only accepts `ES256` (`unsupported alg`). Refuted. |
| SEC-tamper-3 | Expired-token replay | Token with `exp` pushed to 1970 | **Blocked** 401. Refuted. |
| SEC-authz-1 | actor/`opened_by` spoof (IDOR) | Attempt to influence `opened_by` | **Refuted** — `opened_by` is `principal.userId` from the session; body carries only `motherId` (no seam). |
| SEC-idor-1/2/3 | Mother reads another mother's tab (cross-tenant) | Un-scoped `SELECT *`, by-id fetch of motherB's visit as motherA, `/me` scope | **Blocked** by RLS `mother_id = auth.uid()` — returns only own row / zero rows. Refuted. |
| SEC-idor-4 | operator misuse of `/me` | Operator (motherId null) calls `getOwnOpenVisit` | **Blocked** 403. Refuted. |
| SEC-idor-5 | Leaked mother token writes at data layer | `INSERT INTO visits` as `authenticated` mother | **Blocked** — no client INSERT policy on `visits` (defence in depth). Refuted. |
| SEC-money-1 | Client tampers total / float seam | Inspect opened total | **Refuted** — `total_gel === 0`, integer (tetri); no float. |
| SEC-money-2 | Client sets total via body | Zod parse `{ motherId, totalGel, total_gel }` | **Refuted** — extra keys stripped; DTO exposes only `motherId`. |
| SEC-money-3 | Negative total | Raw `INSERT ... total_gel = -1` | **Blocked** by `CHECK (total_gel >= 0)`. Refuted. |
| SEC-race-1 | §M+3.2 duplicate-open (charge fragmentation) | Assert the authority is a DB partial-unique index | **Confirmed present** — `visits_one_open_per_mother` UNIQUE `WHERE (status = 'open')`. |
| SEC-race-2 | §M+3.2 constraint bypass | Raw second `INSERT ... status='open'` for a mother who already has one | **Blocked** by the DB (`duplicate key`) — the guarantee is the DB, not app logic. Refuted. |
| SEC-audit-1 | Audit gap / sensitive-value leak | Genuine create → inspect `visit.opened` audit row | **Refuted** — exactly one audit row; snapshot keys = `{id, motherId, openedBy, status, totalGel}`; no `password` / `access_token` / bearer token leaked. |

The mandatory §M+3.2 concurrency test (real parallel transactions) also exists in the build and was reviewed: `services/api/test/billing/open-visit-race.test.ts` (8-way + repeated-round + 2-way race → exactly one open row, one audit event, no 500).

## Controls Verified

| Control (tech.md § Controls required) | Verified | Notes |
|---|---|---|
| NestJS role guard (operator-only) + `opened_by` from session | **yes** | `RolesGuard` @ `@Roles('reception_admin','admin')` rejects mother/nanuna (SEC-priv-1/2); `opened_by = principal.userId`, no body seam (SEC-authz-1). Role trusted only from a valid ES256 signature (SEC-tamper-1/2/3). |
| DB partial-unique index as the single-open authority | **yes** | `visits_one_open_per_mother` present, UNIQUE + partial `WHERE status='open'`; raw duplicate insert rejected by the DB (SEC-race-1/2). App uses `ON CONFLICT DO NOTHING` + read-back. |
| RLS on `visits` (mother own-row read; operator policy) | **yes** | Mother reads only her own row; cross-tenant by-id returns zero; no client write policy (SEC-idor-1..5). Data-layer backstop confirmed. |
| `AUDIT_LOG visit.opened` on create only, with before/after (§M+2) | **yes** | One row per genuine create (`before=null`, `after`=non-secret snapshot); none on reuse (per open-visit + race tests). No sensitive values in snapshot (SEC-audit-1). |

Controls verified: **4/4**.

## Residual Risk

- **Event bus is a no-op stub (DEP-2).** `BillingEventPublisher.publish` only logs and is emitted post-commit, never throws — a publish failure cannot roll back a committed visit. Downstream consumers (payments/notifications) are later stories; no confidentiality/integrity risk on this story's surface. Acceptable for MVP.
- **Service-role DB connection bypasses RLS by design** (`createDbClient` uses `DATABASE_URL`). This is the intended server-side path; the app-layer guard + the absence of a client write policy are the two independent denials for a leaked tenant token. Acceptable and consistent with sibling modules.

## Decisions Log

- **2026-07-02 — round 0 — CLEAN PASS.** 18 adversarial probes across Auth, Money, Tenancy/RLS, and operator-privilege realms; all threat-model vectors refuted, all 4 required controls verified. 0 confirmed findings, 0 unconfirmed, 0 out-of-scope. Merge not blocked by security. Frontend PR #61 to be merged by the Security agent (deferred gated-lane merge) after CI-green confirmation.
