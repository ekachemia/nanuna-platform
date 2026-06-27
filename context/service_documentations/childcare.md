---
service: childcare
title: Childcare
owned_phases:
  - "§7 — Child custody (check-in / care / release)"
  - "§8 — Metered childcare billing"
status: active
---

# Childcare

## Summary
Owns **custody records** — the safety chain of custody **and** the childcare meter, the heart of
Nanuna's §1 design fact. Check-in opens a `CUSTODY_RECORDS` row on the mother's open visit and
**auto-assigns a Nanuna** under the enforced **ratio cap** (2 children per Nanuna, §7, §M+3.6);
care is supervised; a child is released **only to the registered mother** (§M+3.5). At release it
computes metered minutes **exactly once** from the authoritative check-in/out timestamps (per child,
30-min round-up, 30-min minimum, §8, §M+3.4) and emits a childcare charge for billing. It does
**not** own child profile data (reads from profiles) or the visit tab (→ billing).

## Entities owned (this service is source-of-truth)

- `CUSTODY_RECORDS`
<!-- auto-managed: append-only (tech-architect additions) -->
- `CUSTODY_RELEASE_TOKENS` (us_child_release) — mother app-confirm PIN/QR; hashed at rest, single-use, TTL, bound to `(child_id, mother_id)` to enforce §M+3.5. Service-role-only (never client-readable).
- `CUSTODY_ACTIVITY` (us_nanuna_dashboard) — per-child care notes feed (`child_id`, `custody_id`, `nanuna_id`, `note`, `created_at`); resolves the spec Q-2 activity-log-entity question (dedicated table, not AUDIT_LOG). Recommend a non-blocking §M note adding both tables.

## Entities read from other services

- `CHILDREN` (profiles) — child name, `allergies`, `medical_notes`, `special_needs`, `preferences` *(sensitive child health data, §4)*
- `USERS` (identity) — caregivers (`nanuna`), reception (`reception_admin`), and the registered mother for mother-only release

## Workflows supported

<!-- auto-managed: append-only -->
- Check-in opens an `in_care` custody record on the mother's open visit and auto-assigns the next under-capacity Nanuna; ratio cap (1:2) and one-`in_care`-per-child enforced under concurrency (us_child_checkin_assign, §7, §M+3.3, §M+3.6)
- Release verified by mother app-confirm (PIN/QR) closes the custody record (in_care → released, stamps check_out_at); mother-only release, no other path (us_child_release, §M+3.5)
- Exactly-once metering at release computes metered_minutes from authoritative timestamps (per child, 30-min round-up, 30-min min) and emits a childcare line item to billing; child-in-care blocks visit close (us_childcare_metering, §8, §M+3.4, §10)
- Caregiver dashboard: a Nanuna sees only her assigned in_care children with allergies/medical/special-needs, logs care activity, no billing access (us_nanuna_dashboard, §3, §7)
- TECH (us_child_checkin_assign): custody integrity (§M+3.3) is a **partial UNIQUE index** on `custody_records(child_id) WHERE status='in_care'`; the ratio cap (§M+3.6) is enforced per-transaction via `pg_advisory_xact_lock(hashtextextended(nanuna_id::text,0))` + count `in_care` + conditional insert, auto-advancing to the next under-cap Nanuna (cap = env `CHILDCARE_RATIO_CAP`, default 2; tie-break: fewest in_care then longest-idle). Both golden races carry mandatory real-parallel-transaction tests.
- TECH (us_child_release): mother-only release is a `custody_release_tokens` row (PIN/QR) — hashed at rest, single-use (`consumed_at`), TTL (env `RELEASE_TOKEN_TTL_SEC`, default 300s), bound to `(child_id, mother_id)` (§M+3.5). The transition is an idempotent guarded UPDATE `WHERE status='in_care'`; both success and refusal are audited; refusals are neutral/non-disclosing. No operator-override path in v1.
- TECH (us_childcare_metering): headless event handler on `childcare.custody.released`; `metered_minutes = max(30, ceil(elapsed_min/30)*30)`, `billed_gel = (metered_minutes/60) * CHILDCARE_HOURLY_RATE_GEL` (VAT-incl, GEL). Exactly-once via guarded UPDATE `WHERE metered_minutes IS NULL` + partial UNIQUE index `line_items(source_ref) WHERE type='childcare'`; compute + line-item insert atomic in one transaction. Bad/missing timestamps ⇒ no charge + `metering_skipped` audit. v1 meters at release; the §10 close-block is the safety net (no separate close-time metering pass).
- TECH (us_nanuna_dashboard): caregiver reads are scoped two-layer — NestJS session id (`auth.uid()`) + Postgres RLS `nanuna_id=auth.uid() AND status='in_care'`; the same predicate guards the direct child-fetch (IDOR-proof). No billing-table grant for the `nanuna` role. Activity log resolved to a dedicated `custody_activity` table (not AUDIT_LOG), with each entry also writing an `AUDIT_LOG childcare.activity_logged` (§M+2).

## Related epics

<!-- auto-managed: append-only -->
- epic_childcare_custody
- us_child_checkin_assign
- us_child_release
- us_childcare_metering
- us_nanuna_dashboard

## Public API surface

```
POST /v1/childcare/checkin                          # open in_care custody record(s) + auto-assign a Nanuna (ratio-capped, §7/§M+3.6); accepts childIds[], per-child result array (§M+3.3)
POST /v1/childcare/release                          # mother app-confirm (PIN/QR) verified → in_care → released, stamp check_out_at (§M+3.5); idempotent guarded transition
GET  /v1/childcare/dashboard                        # the authenticated Nanuna's assigned in_care children (scoped by session id, §3)
GET  /v1/childcare/dashboard/child/:childId         # care card: sensitive child data for a held in_care child; 403 if not hers (IDOR guard, §3)
GET  /v1/childcare/dashboard/child/:childId/activity # her recent care-activity entries for that child (scoped)
POST /v1/childcare/activity                         # Nanuna logs a care activity entry (custody_activity + AUDIT_LOG) for an assigned child
```

Brief notes: ratio cap (2/Nanuna) and one-`in_care`-per-child enforced at the DB, not app code
(§M+3.3/§M+3.6); release is mother-only via app-confirm token bound to the child's `mother_id`
(§M+3.5); metered minutes computed exactly once from authoritative timestamps (§M+3.4); every
check-in / assignment / release writes a safety-critical `AUDIT_LOG` event (§M+2); Nanuna queries
are scoped strictly to her assignments (§3); childcare reads sensitive child data from profiles.

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `childcare.custody.checked_in` | A child is checked in and a Nanuna assigned | `custody_id`, `child_id`, `mother_id`, `nanuna_id`, `visit_id` |
| `childcare.custody.released` | A custody record is closed (released to the registered mother) | `custody_id`, `child_id`, `mother_id`, `visit_id`, `check_in_at`, `check_out_at` |

<!-- auto-managed: append-only (tech-architect) -->
TECH note: `childcare.custody.released` is emitted by us_child_release carrying the **authoritative timestamps** (`check_in_at`/`check_out_at`); us_childcare_metering consumes it and computes `metered_minutes`/`billed_gel` exactly once, then creates the billing `childcare` LINE_ITEM (Flow 2). Audit-only safety/integrity events (not domain events): `childcare.custody.checked_in`/`...released` AUDIT_LOG entries (§M+2), `childcare.custody.release_refused` (refused mother-confirm attempt, us_child_release), `childcare.metering_skipped` (bad/missing timestamps, us_childcare_metering), `childcare.activity_logged` (us_nanuna_dashboard).

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| _(none in v1)_ | | Note: childcare does not consume events, but on release it **triggers a billing line item** — billing creates the `childcare` `LINE_ITEM` on the open visit in response to `childcare.custody.released` (Flow 2). |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: childcare
