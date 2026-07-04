---
story_id: us_nanuna_dashboard
status: clean
author: security-agent
created: 2026-07-03
loop_counter: 0
triggered_by: "Sensitive child health data (allergies/medical_notes/special_needs/preferences/photo_url, §4) exposed on a caregiver read surface; IDOR / cross-caregiver scoping is the headline threat (tech.md §Threat Model)"
---

# Security Review — Caregiver dashboard

Authorized testing of the threat-model pain points in `stories/us_nanuna_dashboard/tech.md`
against Nanuna's own services. Environment: **live dev** (Supabase/Postgres via
`services/api/.env`, `DB_POOL_MAX=2`) — never production. Testing exercised the real
`DashboardService` (app layer) and the RLS policies via an impersonated `nanuna` JWT
(`asAuthenticated`, rollback-only). All seeded rows cleaned up (verified: 0 orphaned
`secprobe_%` users / probe children remaining).

## Scope

Reviewed under authorized realms: **PII/KYC** (sensitive child health data),
**Tenancy/RLS** (cross-caregiver isolation), **Auth/Privilege** (role scoping).

Surface exercised:
- `GET /v1/childcare/dashboard` (list — `DashboardService.dashboard`)
- `GET /v1/childcare/dashboard/child/:childId` (care card — `DashboardService.careCard`)
- `GET /v1/childcare/dashboard/child/:childId/activity` (feed — `DashboardService.activityFeed`)
- `POST /v1/childcare/activity` (write — `DashboardService.logActivity`)
- RLS policies on `public.custody_records` + `public.custody_activity`; billing-table denial on `public.visits` / `public.line_items` (migration `0020_custody_activity.sql`)
- Frontend consumer (PR #92): `apps/web/lib/childcare/dashboard.ts` and caregiver pages — checked for client-supplied scope input and billing leakage.

Backend under test is merged to `main` (PR #81). Frontend PR #92 is the read consumer
of the correctly-scoped backend.

## Method

Independent adversarial probe file
`services/api/test/childcare/_sec_probe_nanuna_dashboard.test.ts` (14 cases, run
against the live dev DB), plus re-running the build engine's own security suite
(`dashboard-rls.test.ts`, 7 cases). Seed: two nanunas (A, B), one mother, one child
of A `in_care`-assigned to A, with sensitive fields set to sentinel strings. Attacker
posture: nanuna B (valid JWT) attempting to widen scope to A's child, plus non-nanuna
principals probing the endpoints.

## Findings

No confirmed findings. Every priority pain point was actively exploited and **refuted**.

| Pain point | Vector tested | Result |
|---|---|---|
| PP1 IDOR — care card by guessed valid id | nanuna B `careCard(childOfA)` | **refuted** — `403 ForbiddenAuthzException`, no sensitive data |
| PP1 IDOR — activity feed leak | nanuna B `activityFeed(childOfA)` | **refuted** — empty `[]`, no feed leak |
| PP1 IDOR — list widening | nanuna B `dashboard()` | **refuted** — A's child absent |
| PP1 sensitive data only for held child | nanuna A `careCard(childOfA)` | correct — sentinel allergies/medical returned only to the holder |
| PP1 released mid-session | release A's custody, re-probe | **refuted** — `403` on care card + child drops off dashboard (access ends with assignment, EDGE-2) |
| PP2 privilege — non-nanuna reaches scope | mother / reception principal on careCard + dashboard | **refuted** — `403` (service `nanunaScope` + controller `@Roles('nanuna')`) |
| PP3 care-note write abuse | nanuna B `logActivity(childOfA)` | **refuted** — `403`, no `custody_activity` row written |
| PP3 audit redaction | nanuna A logs a sensitive note | correct — note stored in feed but `audit_log.after.note = '[redacted]'`; sentinel health string absent from the trail |
| PP4 RLS backstop — cross-nanuna read by id | nanuna B JWT selects A's `custody_records` row by id | **refuted** — 0 rows (knowing a valid id is not enough) |
| PP4 RLS backstop — cross-nanuna write | nanuna B JWT inserts activity for A's child (WITH CHECK) | **refuted** — rejected |
| PP4 RLS backstop — author forgery | nanuna B JWT inserts activity claiming A's `nanuna_id` | **refuted** — rejected |
| PP5 no billing — visits | nanuna A JWT selects `visits` | **refuted** — 0 rows (no nanuna grant, AC-5) |
| PP5 no billing — line_items | nanuna A JWT selects `line_items` | **refuted** — 0 rows (AC-5) |
| FE scope input | PR #92 `dashboard.ts` request bodies | correct — only `{childId, note}` travels; caregiver id is server-resolved from the session JWT; no billing endpoint called; `:childId` only filters within the scoped set |

Probe run: **14/14 passed**. Build engine's `dashboard-rls.test.ts`: **7/7 passed**.

## Controls Verified

| Control (tech.md §Threat Model) | Verified | Notes |
|---|---|---|
| Session-derived scoping on every read/write; reject client-supplied caregiver/child scope | yes | `nanunaScope()` uses `principal.userId` only; same scoped predicate on list/careCard/logActivity/feed; FE never sends a scope id |
| RLS on `custody_records` + `custody_activity` for the `nanuna` role; no billing grant | yes | Cross-nanuna read/write/author-forge all denied under a real nanuna JWT; `visits`/`line_items` return 0 rows |
| Sensitive data returned only for a current `in_care` assignment | yes | Care card 403s once the child is released (EDGE-2); list exposes only boolean safety badges, not free-text |
| Audit every activity entry (§M+2) | yes | Each `logActivity` writes `childcare.activity_logged`; audit `after` redacts the note (`[redacted]`), no sensitive health data in the trail |
| IDOR test (EDGE-3) — the headline check | yes | Direct-fetch, feed, list, and write all refuse a foreign/released/unknown id at both app and RLS layers |

**5/5 controls verified.**

## Residual Risk

- Two-layer scoping (app + RLS) must stay in sync (tech.md RISK-2). Confirmed both
  layers currently agree; RLS independently denies cross-nanuna access even with the
  app scope bypassed, so an app-layer regression cannot silently widen access. No
  action required — this is the intended defense-in-depth.
- Care notes are free-text; a caregiver could type sensitive data into a note. The
  note is stored in the queryable feed (by design, D-3/D-5) but is redacted in the
  audit trail. Accepted residual — matches the locked v1 decision.

## Decisions Log

- **Round 0 (2026-07-03) — clean pass.** 14 adversarial probes + 7 build-engine RLS
  tests run against the live dev DB. All priority pain points (IDOR, RLS backstop,
  billing denial, care-note write abuse, audit redaction, privilege) refuted. Zero
  confirmed findings. Merge not blocked by security. Frontend PR #92 verified as a
  correctly-scoped read consumer (no client scope input, no billing surface).
  Proceeding to merge #92 and advance security → done.
