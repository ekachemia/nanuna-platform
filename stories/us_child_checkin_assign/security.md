---
story_id: us_child_checkin_assign
status: clean
author: security-agent
created: 2026-07-02
loop_counter: 0
triggered_by: "childcare custody — sensitive child health data (allergies/medical_notes/special_needs), safety chain-of-custody, cross-tenant (per-mother) isolation, ratio-cap safety invariant"
---

# Security Review — Check-in & assign a Nanuna (ratio-capped)

## Scope

Authorized adversarial testing of the `tech.md` § Threat Model for `us_child_checkin_assign`,
against the **live dev Supabase/Postgres** (never production). Backend is the real attack surface
(FE PR #69 is a thin console over the merged BE endpoint, PR #66).

Realms exercised: **Tenancy/RLS**, **PII/KYC (sensitive child health data)**, **Auth/privilege
(role boundary + server-resolved tenancy)**, **money/settlement-adjacent safety invariant (ratio cap)**,
**Admin/audit integrity**.

Endpoints / surfaces reviewed:
- `POST /v1/childcare/checkin` — `ChildcareController` (`@Roles('reception_admin','nanuna')`, `JwtAuthGuard`+`RolesGuard`).
- `ChildcareService.checkin` / `checkinOne` / `assignUnderCapNanuna` — the check-in transaction.
- `public.custody_records` RLS + the two golden-race DB guards (migration `0013_custody.sql`).
- The cooperating `public.children FOR UPDATE` lock shared with the profiles archive path (D-6).

Method: a temporary adversarial probe suite drove `ChildcareService` and raw RLS-impersonated
transactions (`asAuthenticated` = `authenticated` role + `request.jwt.claims` GUC) against the real
DB, then was deleted. All 6 threat vectors were exercised with real parallel transactions where a
race applies. All seeded users/children/visits/custody/audit rows were cleaned up (verified: 0
leftover `sec_%@ex.test` users, 0 leftover probe children).

## Findings

**No confirmed findings. All seven threat vectors in `tech.md` § Threat Model were refuted.**
Nothing blocks the merge.

### TV-1 — Spoofed `mother_id`/`visit_id`/`nanuna_id` in request body → REFUTED

**Method:** submitted a body with extra `motherId`/`visitId`/`nanunaId` pointing at a *different*
mother B while `childIds` belonged to mother A.
**Result:** the DTO (`CheckinRequest`) accepts only `childIds`; the service resolves the open visit
and `mother_id` from the child's own `children.mother_id` (`resolveOpenVisit`) and the nanuna via
`assignUnderCapNanuna` — the spoofed values are never read. The custody row bound to mother A's real
mother/visit; never mother B's. Server-side resolution confirmed.

### TV-2 — IDOR / RLS on custody + sensitive child data → REFUTED

**Method:** created an `in_care` custody row assigned to nanuna A, then attempted to `SELECT` it as
nanuna B, and as the child's mother, under real RLS (impersonated `authenticated` role + JWT claims).
Also attempted a client-side `INSERT` as a nanuna.
**Result:**
- Nanuna B sees **0 rows** (the `"custody nanuna own in_care read"` policy scopes to
  `nanuna_id = auth.uid() AND status='in_care'`). Nanuna A sees her own row (1). Cross-nanuna read of
  another caregiver's assigned child is blocked at the data layer.
- The mother sees **0 rows** — there is deliberately no mother read policy on `custody_records`.
- A nanuna's direct `INSERT` is **blocked** by RLS (no client write policy; writes are service-role
  only); no row was created. Both the app guard and the absence of a write policy deny it.
The AC-6 sensitive-data read (`allergies`/`medical_notes`) is thus reachable only by a caregiver who
currently holds the child `in_care`.

### TV-3 — Ratio-cap bypass under concurrency (§M+3.6) → REFUTED

**Method:** parked every other active nanuna at cap so a single target nanuna had the only free slots,
then fired **6 check-ins of 6 distinct children in real parallel transactions**.
**Result:** the invariant held — **no single nanuna ever exceeded cap=2**. The target nanuna committed
exactly 2 `in_care` rows; the surplus was blocked/re-routed. The `pg_advisory_xact_lock(hashtext...
(nanuna_id))` + in-transaction `COUNT` + conditional insert serializes assignments per nanuna.
Deadlock-free because candidate locks are acquired in a fixed `id ASC` order across all transactions.
> Note: an initial probe run showed "4 successful check-ins", which on inspection were distributed
> **across two different nanunas** (a concurrent agent seeded an extra caregiver on the shared dev DB) —
> 1 + 2, with the target at exactly cap. This was a shared-environment artifact, not a bypass; the
> re-run with a per-nanuna max-count assertion confirmed no caregiver exceeds the cap.

### TV-4 — Custody duplication under concurrency (§M+3.3) → REFUTED

**Method:** two check-ins of the **same** child fired in parallel.
**Result:** exactly **≤1 `in_care` row** per child. The partial-unique index
`uniq_custody_in_care_per_child ON (child_id) WHERE status='in_care'` is fully declarative; the loser
raises `23505` and is mapped to `already_in_care` (not a 500). The DB is authoritative; the app cannot
create a duplicate chain of custody.

### TV-5 — Archive ∥ check-in TOCTOU (D-6, fixes `us_edit_child_profile` F-1) → REFUTED

**Method:** raced the profiles archive path (`SELECT ... FROM public.children WHERE id=:c FOR UPDATE`,
block if an `in_care` custody exists, else set `archived_at`) against `ChildcareService.checkin` for
the same child, real parallel transactions.
**Result:** the child was **never** left both `archived_at IS NOT NULL` **and** holding an `in_care`
row. Both paths contend on the same `children` row lock, so they serialize: if check-in wins the lock,
archive observes the `in_care` row and refuses; if archive wins, check-in observes `archived_at` and
returns `child_archived`. Additionally verified an already-archived child yields `child_archived` with
no custody row.

### TV-6 — Audit integrity & no PII leakage → REFUTED

**Method:** checked in a child with sentinel sensitive values (`allergies='SECRET_ALLERGEN'`,
`medical_notes='SECRET_CONDITION'`), inspected the audit row.
**Result:** exactly **one** `childcare.custody.checked_in` audit row per check-in, written **in the same
transaction** as the custody insert (an audit failure rolls back the check-in — no unaudited safety
record). `actor_user_id` = the authenticated staff principal (`operator.userId`), never a
client-supplied id. The audit `after` payload carries only ids + status — **no sensitive child health
data** (sentinel strings absent).

### Privilege boundary (role) — REFUTED (verified by guard inspection + existing identity tests)

`ChildcareController` is guarded by `JwtAuthGuard` (401 on missing/expired/tampered token, fail-closed)
+ `RolesGuard` with `@Roles('reception_admin','nanuna')`. `RolesGuard.canActivate` throws
`ForbiddenAuthzException` (403) for any principal whose role is not in the allow-list, with no write —
so `mother` and `admin` are rejected. The actor id is taken from the verified JWT principal, never the
body.

## Controls Verified

| Control (from tech.md § Controls required) | Verified | Notes |
|---|---|---|
| RLS on `custody_records` (nanuna own-assignment reads; operator scope; service-role writes) | yes | TV-2: cross-nanuna read = 0 rows; mother read = 0 rows; client INSERT blocked. Policies in `0013_custody.sql`. |
| Server-side resolution of `mother_id`/`visit_id` (reject body-supplied tenancy fields) | yes | TV-1: DTO carries only `childIds`; visit+mother resolved from `children.mother_id`; nanuna auto-assigned. |
| Audit every check-in + assignment in-transaction (§M+2) | yes | TV-6: one audit row per check-in, in the insert transaction, actor = JWT principal, no sensitive fields. |
| Golden-race coverage is a hard gate (EDGE-1 ratio cap, EDGE-2 double check-in, non-skippable) | yes | TV-3 (cap never exceeded under 6-way parallel) + TV-4 (≤1 in_care per child under parallel double check-in). |
| Cooperating `children FOR UPDATE` lock (archive ∥ check-in serialize; D-6) | yes | TV-5: never both archived and in_care under the parallel race; archived child → `child_archived`. |
| Role boundary — only `reception_admin`/`nanuna` may check in (§3/§7) | yes | Guard inspection: `@Roles` + `RolesGuard` fail-closed 403 for other roles; actor from JWT. |

## Residual Risk

- **RISK-1 (accepted, per tech.md):** the ratio cap is procedural (advisory-lock + count + conditional
  insert), not a single declarative constraint. Mitigation is verified working under real parallel
  transactions (TV-3); the per-nanuna serialization holds. Acceptable.
- **Shared dev DB:** testing ran against the live dev DB shared with other agents; some capacity
  outcomes are non-deterministic. Handled by asserting on the *invariant* (no nanuna over cap; ≤1
  in_care per child) rather than exact win counts, and by parking-others-at-cap where determinism was
  needed. No production data was touched or exfiltrated.
- **Spec/prompt vs contract note (info, not a finding):** the review-task note said "only
  reception_admin/admin may check in; mother/nanuna cannot." The authoritative locked contract
  (`tech.md` AC-1/AC-2, spec User Story, §7 auto-assign, and the controller `@Roles`) admits
  **`reception_admin` and `nanuna`** — a nanuna checking in and self-assigning is by design. Testing was
  performed against the locked `tech.md` contract. If the intended policy is actually `admin`-inclusive
  / `nanuna`-exclusive, that is a spec change for BA/Tech, not a security defect in the built code.

## Decisions Log

- **2026-07-02 — Round 0 (initial security review).** Story marked `sensitivity: true` (childcare custody
  / sensitive child health data). Exercised 6 threat vectors (TV-1..TV-6) + the role boundary against the
  live dev DB with a temporary probe suite (deleted after run) and RLS impersonation. **All refuted; 0
  confirmed findings.** All 6 required controls verified. Verdict: **clean** — merge not blocked by
  security. Frontend PR #69 to be merged by the security agent per the gated-frontend lane, then
  `advance(security→done)`.
