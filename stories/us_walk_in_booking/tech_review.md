---
story_id: us_walk_in_booking
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: false
---

# Independent design review — Reception creates a walk-in

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (walk-in at in_progress) | yes — INSERT type=walk_in, status=in_progress, server-resolved mother_id | yes — Happy path "reception_admin creates a walk-in for mother M" | ok |
| AC-2 (no double-book, DB-level) | yes — reuses the SAME two `EXCLUDE` constraints as appointments | yes — Failure (MANDATORY) walk-in vs appointment race (provider) + walk-in vs walk-in (room) | ok |
| AC-3 (variable duration) | yes — booker sets window, hint pre-fills | yes — Happy path "custom walk-in length" | ok |
| AC-4 (skips lead/horizon) | yes — D-2, no horizon/lead check | yes — Happy path "walk-in starting now() … accepted" (explicit no-horizon assertion) | ok |
| AC-5 (childcare optional) | yes — never gated on a child | yes — Happy path "no child ⇒ succeeds" | ok |
| EDGE-1 (walk-in vs appointment race, one constraint space) | yes — D-4 shared constraint space; partial WHERE includes in_progress | yes — Failure (MANDATORY) cross-type race on provider; exactly-one assertion | ok |
| EDGE-2 (no free resource) | yes — advisory availability view surfaces busy | yes — Failure "no free resource … visibility, not a crash" | ok |
| EDGE-3 (inactive resource) | yes — active=true check at insert | yes — Boundary "walk-in against deactivated service/provider/room ⇒ 422" | ok |
| EDGE-4 (booked vs in_progress lifecycle) | yes — default in_progress; enum supports booked path | yes — Boundary "default in_progress; booked→in_progress transition" | ok |

## Findings

### F-1 (advisory · concurrency) — cross-type constraint sharing is correct and verified
The critical risk for walk-ins is that they might double-book a provider/room already held by an
appointment (or vice-versa). The design correctly reuses the *same* two `EXCLUDE` constraints with a
single `BOOKINGS` table and a partial WHERE that includes `in_progress` — so an `in_progress` walk-in
both respects existing active bookings and blocks future overlapping ones, regardless of `type`. The
rejected-alternative (a separate walk-in table/constraint) is correctly identified as defeating §M+3.1.
The mandatory charter includes the cross-type race (transaction A inserts a `booked` appointment,
transaction B inserts an `in_progress` walk-in on the same provider, both commit ⇒ exactly one), which
is precisely the test that proves the shared constraint space. Race defeated. No gap.
**Suggested fix:** none. **Ref:** AC-2 / EDGE-1 / §M+3.1

### F-2 (advisory · multi-tenancy/authz) — server-resolved mother_id is correct; note the validation order
`mother_id` is correctly server-resolved from a `motherId` field the service validates as a `role='mother'`
user (D-3) — it is NOT the operator's session id and NOT an unvalidated body field. This is the right call
(reception books on the mother's behalf; the booking must belong to her). The charter tests both the happy
path and the "motherId not a mother ⇒ 422." One thing worth pinning for the build engine: the
`role='mother'` lookup crosses into identity's USERS — ensure it reads the canonical role source (the same
`app_metadata.role` / USERS row identity owns), not a stale copy, so a demoted/non-mother id cannot slip
through. Disclosed adequately; advisory.
**Suggested fix:** state the authoritative source for the `role='mother'` validation (identity USERS /
JWT-issued role) in the contract notes. **Ref:** AC-1 / D-3

## Verdict
**pass** — Contract is sound and fully covered. The walk-in correctly reuses the appointment
`BOOKINGS` table + the two `EXCLUDE` constraints as ONE constraint space, so walk-ins and appointments
cannot double-book each other; the mandatory cross-type parallel-transaction test proves it. The
lead/horizon exemption is correct (a walk-in starts now), active-resource and end>start checks remain,
and `mother_id` is server-resolved-and-validated rather than spoofable. The hard dependency on
us_book_appointment's migration (DEP-1) is correctly flagged. Sensitivity `false` is correct:
operator-created booking metadata, no money movement (fee/charge are billing/payments), no PII beyond a
mother reference scoped by §3, no credentials, no new auth surface. Advancing to dev.
