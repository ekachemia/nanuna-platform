---
epic_id: epic_child_profiles
title: Child Profiles
status: ready-for-ba
derived_from: [C2]
service: profiles
source: from_prd.md
created: 2026-06-26
---

# Epic: Child Profiles

## Theme

The mother-owned child profile — name, DOB, **allergies/medical notes**, special needs/
preferences, and photo (§4). This data is **sensitive** (a child's health data) and is the
source of truth the childcare epic reads when a Nanuna is assigned. Edits are audited (§M+2);
display is restricted to the mother and authorized operators.

## Proposed stories

### us_create_child_profile — Create a child profile
Mother creates a child profile capturing name, DOB, allergies/medical notes, special needs/preferences, and photo.
- **Phase:** §4 Onboarding · **Role:** mother · **Entities:** `CHILDREN` · **Service:** profiles · **Confidence:** High

### us_edit_child_profile — Edit a child profile (audited)
Mother edits any profile field; changes to sensitive fields are audited with before/after state (§M+2).
- **Phase:** §4 Onboarding · **Role:** mother · **Entities:** `CHILDREN` · **Service:** profiles · **Confidence:** Medium

### us_reception_manage_child — Reception manages a profile at the desk
`reception_admin` creates/edits a child profile on a mother's behalf at check-in.
- **Phase:** §4 Onboarding · **Role:** reception_admin · **Entities:** `CHILDREN` · **Service:** profiles · **Confidence:** Medium

## Logic of combination

All three realize **C2 — Child profile management**, cohering around `CHILDREN`. Separated by
actor/flow (mother self-service create vs. edit vs. reception-on-behalf) rather than by field, so
sensitive-data handling and audit live as acceptance criteria across all three. The Nanuna's
read view of this data is delivered in [epic_childcare_custody](epic_childcare_custody.md).
