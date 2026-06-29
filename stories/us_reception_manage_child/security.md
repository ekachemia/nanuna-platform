---
story_id: us_reception_manage_child
status: clean
author: security-agent
created: 2026-06-29
loop_counter: 0
triggered_by: "operator manages sensitive child PII/health data cross-mother on a mother's behalf — broadest cross-tenant exposure of the three child-profile stories"
---

# Security Review — Reception manages a child profile at the desk

## Scope

Reviewed under authorized realms **Auth**, **PII/KYC**, **Tenancy/RLS**, **Admin**
(operator privilege). Environment: **live dev DB** (Supabase Postgres reached via
`services/api/.env` `DATABASE_URL`/`SUPABASE_URL`) through the NestJS service +
Zod pipe + auth-spine layer — never production.

Endpoints / surface exercised (all under `@Controller('v1/profiles/reception/children')`,
guarded `JwtAuthGuard` → `RolesGuard` + `@Roles('reception_admin','admin')`):

- `POST   /v1/profiles/reception/children`        — create on behalf (`createChildOnBehalf`)
- `PATCH  /v1/profiles/reception/children/:id`    — edit on behalf (`updateChildAsOperator`)
- `POST   /v1/profiles/reception/children/:id/archive` — archive on behalf (`archiveChildAsOperator`)

Supporting primitives reviewed: `JwtVerifier` (ES256, signed `app_metadata.role`),
`JwtAuthGuard`, `RolesGuard`, `ProfilesService.assertOperator` / `assertTargetMother`,
`redactChildForAudit` / `diffChildForAudit`, `ZodValidationPipe`, migration
`0003_users_role_no_self_escalation.sql`.

## Findings

No confirmed exploitable findings. Every threat vector in tech.md § Threat Model was
exercised and confirmed mitigated. No finding has `status: open`.

### Finding SEC-1 (advisory only — not exploitable, do not loop)

**Severity:** info

**Location:** `redactChildForAudit` / `SENSITIVE_CHILD_FIELDS` in `services/api/src/modules/profiles/dto/child.dto.ts`

**Description:** `special_needs` is recorded verbatim in the audit trail (it is *not*
in `SENSITIVE_CHILD_FIELDS = [allergies, medicalNotes, photoUrl]`). This is faithful
to the locked spec/tech contract (AC-3 sensitivity set is exactly those three fields);
`special_needs` is treated as descriptive, not clinical. Flagged for visibility only.

**Recommendation:** None for this story — matches the locked contract. If product later
reclassifies `special_needs` as clinical PII, add it to `SENSITIVE_CHILD_FIELDS`.

**Status:** accepted

---

## Controls Verified

| Control (from tech.md § Controls required) | Verified | Notes |
|---|---|---|
| Role gate restricting desk routes to `reception_admin`/`admin` | yes | `RolesGuard` + `@Roles('reception_admin','admin')` on the controller (primary gate); `assertOperator` re-checks `OPERATOR_ROLES` in the service (defence-in-depth, fails closed). A `mother` (managing another's child) or `nanuna` Principal is rejected with NO read/write — confirmed by the live suite (`ac4_*`) and re-confirmed directly. |
| Audit actor always the authenticated operator; no client-supplied actor accepted | yes | `actorUserId` is always `operator.userId` from the verified Principal. No `actorId` field exists in any DTO; `ZodValidationPipe` (`safeParse`, non-strict) STRIPS smuggled `actorId`/`actor_user_id`/`actorUserId` keys before they reach the service. PROBE-1 (authored here) confirmed end-to-end: a hostile body naming the mother as actor still persists the operator as `actor_user_id`. |
| Explicit, validated target `mother_id` on create (confirmed mother); reject `role ≠ mother` | yes | `assertTargetMother` reads `public.users.role`; a missing account or non-mother role → `409 mother_not_found`, no `children` row. Confirmed live (`edge1_*`, `edge2_*`): ghost UUID, a `nanuna` id, and the operator's own id all rejected with no write. `CHILDREN.mother_id` is the server-set target, never the operator. |
| Service-role bypass confined to guarded operator routes; `mother_id` server-set | yes | Cross-mother write happens only behind the guard + `assertOperator`; `mother_id` is set from the validated request target, never trusted for ownership beyond the role check. The operator capability is the intended §3 privilege, not a general IDOR — non-operators are blocked. Self-service paths keep RLS own-row scoping (`tenantFilter`). |
| Sensitive-field redaction in every desk audit entry, asserted by test | yes | `allergies`/`medicalNotes`/`photoUrl` collapse to `{ set: true }` / `null` presence markers in both `child.created` and `child.updated` audits. Live suite asserts raw values (`peanuts`, `asthma`, `photo.jpg`, `pollen`, `dust`) never appear in the trail. |
| (carry-through) Archive ∥ check-in serialization — child never both archived and in_care | yes | Reused corrected guard (`SELECT ... FOR UPDATE` on `children` → in-care `EXISTS` under the lock → set `archived_at`). Mandatory desk parallel-transaction golden race passes both interleavings (`reception-archive-checkin-race.test.ts`, 3/3, real parallel txns). |
| (carry-through) Role-column lockdown (migration 0003) holds | yes | PROBE-3 (authored here) queried `information_schema.column_privileges` at the live DB: `authenticated`/`anon` have NO `UPDATE` grant on `public.users.role` — a signed-in mother cannot self-escalate via PostgREST. |
| Secret key server-only | yes | No `SUPABASE_SECRET_KEY` / service_role reference anywhere in `apps/web`; FE uses only `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (anon). No secret in a `NEXT_PUBLIC_*` var. JWT role read only from the signed `app_metadata.role` claim (no `alg:none`/HS bypass; `exp` enforced; fail-closed). |

## Residual Risk

- **RISK-1 (operator confirms the WRONG mother at the desk)** — accepted/advisory.
  Mitigated by the required confirmed `motherId` + the UX confirm-before-act gate;
  correction is an audited edit. Re-parenting mechanics deferred (Q-1). Not exploitable
  by an attacker — it is an operator data-entry hazard, not a control bypass.
- **SEC-1** `special_needs` not redacted — accepted, faithful to the locked contract.
- Forward-compat: `custody_records` table is absent (childcare epic not yet shipped);
  the in-care archive guard is forward-compatible (`to_regclass` probe) and becomes
  fully active automatically when childcare lands. No action for this story.
- MVP scope: no rate-limit on the desk endpoints; no mother-search endpoint
  (NFR-2 — confirm-by-id by design). Both are accepted MVP decisions, non-exploitable.

## Decisions Log

- **2026-06-29 — Round 0 (initial security review).** Parsed tech.md § Threat Model
  (6 vectors). Exercised all in-scope vectors against the live dev DB:
  - Ran `reception-manage-child.test.ts` (17 tests) + `reception-archive-checkin-race.test.ts`
    (3 tests) → 20/20 pass: operator-only gate, mis-attribution guard, audit attribution,
    redaction, idempotent re-archive, archive∥check-in golden race.
  - Authored + ran two additional adversarial probes (now removed — input artifacts, not
    build artifacts): PROBE-1 audit-actor spoof via body (Zod strips `actorId`; persisted
    actor stays the operator) and PROBE-3 migration-0003 role lockdown holds live
    (`authenticated`/`anon` have no `UPDATE(role)` grant). Both pass.
  - Static review of `JwtVerifier` (ES256 signed-claim role, sig verified, `exp` enforced,
    fail-closed), `RolesGuard`/`assertOperator` (defence-in-depth, fails closed), and FE
    key usage (publishable/anon only; no secret leak).
  - **Verdict: GREEN — no confirmed exploitable findings.** SEC-1 (special_needs not
    redacted) is accepted as faithful to the locked spec. Merge not blocked.
    Frontend PR #54 to be merged by the security agent on this clean pass.
