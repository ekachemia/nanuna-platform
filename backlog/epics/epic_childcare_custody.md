---
epic_id: epic_childcare_custody
title: Childcare & Custody
status: ready-for-ba
derived_from: [C6, C7, C11]
service: childcare
source: from_prd.md
created: 2026-06-26
---

# Epic: Childcare & Custody

## Theme

The safety chain of custody **and** the childcare billing meter — the heart of Nanuna's design
fact (§1). Check-in assigns a Nanuna under an enforced **ratio cap** (§7, §M+3.6); a child is
released **only to the registered mother** (§M+3.5); metered time (per child, 30-min round-up,
30-min minimum) becomes a childcare line item (§8). Reads sensitive child data from
[epic_child_profiles](epic_child_profiles.md); writes the childcare `LINE_ITEM` into
[epic_visit_billing](epic_visit_billing.md).

## Proposed stories

### us_child_checkin_assign — Check-in & assign a Nanuna (ratio-capped)
`reception_admin`/`nanuna` opens a custody record and assigns a Nanuna; assigning past the configured ratio cap is blocked, even under concurrency (§M+3.3, §M+3.6). Ratio number is OPEN.
- **Phase:** §7 Custody · **Role:** reception_admin / nanuna · **Entities:** `CUSTODY_RECORDS` · **Service:** childcare (→ profiles) · **Confidence:** High

### us_child_release — Release to the registered mother only
Closing custody verifies the requester is the registered mother (or authorized operator); no other path releases a child (§M+3.5).
- **Phase:** §7 Custody · **Role:** reception_admin / nanuna · **Entities:** `CUSTODY_RECORDS` · **Service:** childcare · **Confidence:** High

### us_childcare_metering — Meter childcare into a charge
On release (or at visit close) compute metered minutes once from authoritative timestamps (per child, 30-min round-up, 30-min min) and create a childcare line item (§8, §M+3.4).
- **Phase:** §8 Metered childcare · **Role:** system · **Entities:** `CUSTODY_RECORDS` → `LINE_ITEMS` · **Service:** childcare (→ billing) · **Confidence:** High

### us_nanuna_dashboard — Caregiver dashboard
A Nanuna sees only her assigned children with allergies/medical notes + special needs, and logs care activity.
- **Phase:** §7 Custody · **Role:** nanuna · **Entities:** `CUSTODY_RECORDS`, `CHILDREN` · **Service:** childcare (→ profiles) · **Confidence:** Medium

## Logic of combination

`us_child_checkin_assign` + `us_child_release` realize **C6 — Child custody & care**;
`us_childcare_metering` realizes **C7 — Metered childcare billing**; `us_nanuna_dashboard`
realizes **C11 — Caregiver dashboard**. Grouped because all four are the custody lifecycle of one
bounded context (childcare), sharing the custody-integrity, mother-only-release, and ratio-cap
golden races (§M+3.3/3.5/3.6).
