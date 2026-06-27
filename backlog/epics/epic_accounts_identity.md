---
epic_id: epic_accounts_identity
title: Accounts & Identity
status: ready-for-ba
derived_from: [C1, C12]
service: identity
source: from_prd.md
created: 2026-06-26
---

# Epic: Accounts & Identity

## Theme

Authentication and accounts for every actor — mothers (self-service) and staff
(`reception_admin`, `nanuna`) — plus role-based access. This is the **foundational** epic: every
other story depends on a resolved, authenticated identity and role (§3). Email/password signup
with email verification (§4); the verification *email delivery* itself lives in
[epic_notifications](epic_notifications.md) (`us_email_verification`).

## Proposed stories

### us_mother_signup — Mother signup + email verification
A mother registers with email + password and verifies via an emailed link before the account is usable.
- **Phase:** §4 Onboarding · **Role:** mother · **Entities:** `USERS`, `NOTIFICATIONS` · **Service:** identity (→ notifications) · **Confidence:** High

### us_mother_login — Mother login, session & password reset
Verified mother logs in, gets a session; can reset a forgotten password.
- **Phase:** §4 Onboarding · **Role:** mother · **Entities:** `USERS` · **Service:** identity · **Confidence:** High

### us_staff_accounts — Staff account provisioning
`reception_admin` creates staff accounts (`reception_admin`, `nanuna`) and assigns their role.
- **Phase:** §4 (staff onboarding) · **Role:** reception_admin · **Entities:** `USERS` · **Service:** identity · **Confidence:** Medium

### us_role_access_control — Role-based access control
Enforce role + `mother_id` scoping across the app: mothers see only their own data; nanunas see only assigned children; reception has operator scope (§3).
- **Phase:** cross-cutting · **Role:** all · **Entities:** `USERS` · **Service:** identity · **Confidence:** Medium

## Logic of combination

All four stories realize **C1 — Accounts & identity** (and the trigger half of **C12** for the
verification email). They cohere around `USERS` + auth and must land before mother- or
staff-driven flows in other epics can be exercised. `us_role_access_control` is the cross-cutting
authz spine that the tenant-scoping rule (§3) and every later read/write depends on.
