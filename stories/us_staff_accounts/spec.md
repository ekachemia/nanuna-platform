---
story_id: us_staff_accounts
title: Staff account provisioning
status: needs-design
phase: "§4 — Onboarding & profiles (staff onboarding)"
side: staff
service: identity
entities_touched: [USERS, AUDIT_LOG]
state_machines_touched: ["USERS.role assignment (reception_admin | nanuna)"]
complexity: small
created_at: 2026-06-26
epic: epic_accounts_identity
derived_from: [C1]
---

# Staff account provisioning

## User Story
As an **admin** (an elevated `reception_admin`), I want to create staff accounts for reception and
caregiver roles and assign each one its role, so that venue staff (`reception_admin`, `nanuna`) can
log in and perform their duties — without exposing account creation to the public or to ordinary
staff.

## Context & Business Value
Staff are the operator backbone of the venue (§2, §3): `reception_admin` runs the desk and `nanuna`
caregivers supervise children. Unlike mothers, staff are **provisioned by an admin, not
self-signed-up** (§3 lists only `mother` as self-service). Restricting who can mint staff accounts
and auditing every creation/role change (§M+2, permission changes) keeps the role set — which the
whole authz spine (`us_role_access_control`) depends on — trustworthy.

## Acceptance Criteria

### AC-1: An admin provisions a staff account
**Given** the requester is authenticated as an admin (an elevated `reception_admin`, see D-1)
**When** they create a staff account supplying an email and a target role ∈ {`reception_admin`, `nanuna`}
**Then** a `USERS` row is created with that `role` and a unique, case-insensitive email;
**And** the account is created **without** a self-chosen password — credentials are established via the invite/set-password flow (AC-2 / D-2), not typed by the admin;
**And** an `AUDIT_LOG` `staff.account_created` permission event is written (actor = admin; target user id, assigned role; §M+2).

### AC-2: Provisioned staff set their own password before first use
**Given** a freshly provisioned staff `USERS` row with no usable password yet
**When** the staff member follows the emailed invite/set-password link
**Then** they set a password (≥8 chars, per `us_mother_signup` D-4), stored only as a salted `password_hash` (never plaintext/logged, §M+2);
**And** the account becomes usable for login;
**And** an `AUDIT_LOG` `staff.password_set` event is written. *(Staff are provisioned, never self-signed-up — D-2.)*

### AC-3: Only an admin may create staff or change roles
**Given** the requester is **not** an admin (an ordinary `reception_admin`, a `nanuna`, or a `mother`)
**When** they attempt to create a staff account or change another user's role
**Then** the request is refused (forbidden) and no `USERS` row is created or modified;
**And** an `AUDIT_LOG` entry records the denied permission attempt (§M+2). *(Enforced via the authz spine, `us_role_access_control`.)*

### AC-4: An admin changes a staff member's role
**Given** an admin and an existing staff `USERS` row
**When** the admin changes that user's `role` between `reception_admin` and `nanuna`
**Then** `USERS.role` is updated to the new value;
**And** an `AUDIT_LOG` `staff.role_changed` permission event is written with **before/after** role (§M+2).

## Edge Cases & Negative Scenarios

### EDGE-1: Provisioning an email that already exists
Creating a staff account with an email already in `USERS` (mother or staff) is rejected with an
explicit "email already in use" message; no second row is created. Email uniqueness is
case-insensitive (consistent with `us_mother_signup` EDGE-5).

### EDGE-2: Attempting to assign an invalid or mother role
A provisioning request asking for any role outside {`reception_admin`, `nanuna`} (e.g. `mother`) is
rejected — staff provisioning may only mint operator roles (§3); mothers self-sign-up via
`us_mother_signup`.

### EDGE-3: Invite/set-password link expired or already used
An expired or already-consumed invite link shows an "invite expired" screen; an admin can re-issue
the invite. The account stays unusable (no password) until a valid invite is completed.

### EDGE-4: Admin demoting or changing their own role
Guard against an admin accidentally removing the last admin's elevated access (lockout of staff
management). At minimum, the system prevents leaving zero admins; exact rule deferred to Q-2.

## Out of Scope

- **OOS-1: Mother self-signup** — owned by `us_mother_signup`; staff are provisioned, not self-registered.
- **OOS-2: Login, session, and password reset mechanics** — owned by `us_mother_login` (the same login/reset paths serve staff; the session mechanism is its Q-1).
- **OOS-3: The role-enforcement engine itself** — owned by `us_role_access_control`; this story relies on it to gate "only an admin may create staff."
- **OOS-4: Service-provider and café-staff logins** — they have **no logins in v1** (§2, §3); `reception_admin` acts for them.

## Flat Screens

| Screen | Purpose |
|---|---|
| Staff list (admin) | View existing staff accounts and their roles |
| Create-staff form | Admin enters email + selects role (reception_admin / nanuna) |
| Role-change control | Admin changes an existing staff member's role (AC-4) |
| Invite-sent confirmation | Confirms the set-password invite was emailed |
| Set-password (invitee) | Provisioned staff set their first password (AC-2) |
| Forbidden / not-authorized notice | Shown when a non-admin attempts provisioning (AC-3) |

## Decisions log

### D-1: Who may create staff accounts
**Chosen: Only an admin (an elevated `reception_admin`)**

Rationale (per human): both `reception_admin` and `nanuna` accounts may be created only by an admin
— an elevated reception_admin. Ordinary `reception_admin` and `nanuna` users cannot create accounts.
Concentrates account minting in a trusted role.

Considered and rejected:
- Any `reception_admin` can create staff — too broad; every desk operator could mint accounts.
- A separate dedicated "owner" role — adds a fourth role beyond §3's canonical set; deferred.

### D-2: Credential establishment
**Chosen: Admin provisions; staff set their own password via invite link**

Rationale (per human): staff are provisioned by an admin via an invite/set-password flow, **not**
self-signup. The admin never types the staff member's password — the invitee sets it themselves,
keeping it secret from the admin.

Considered and rejected:
- Admin sets a temporary password and shares it — the admin learns the credential; weaker.
- Open staff self-signup — contradicts §3 (only `mother` self-serves).

### D-3: Auditing staff account & role changes
**Chosen: Audit every creation and role change with before/after**

Rationale (per human): staff account creation and role changes are permission changes and must be
audited per §M+2 (before/after state, actor = admin).

Considered and rejected:
- Audit creation only, not role changes — role changes are exactly the permission events §M+2 targets.

## Open Questions for Product

- **Q-1: Deactivation / offboarding of staff.** This story covers creation and role change; how a
  departing staff member's account is disabled (vs deleted, preserving audit history) is not yet
  specified — flag for a follow-up story.
- **Q-2: Last-admin protection rule (EDGE-4).** The exact safeguard preventing the removal of the
  final admin's elevated access should be confirmed with product / Security.
- **Q-3: Source of the "admin" elevation.** D-1 introduces an elevated `reception_admin` ("admin")
  beyond §3's three canonical roles. Whether this is a flag on `USERS` or a distinct role should be
  resolved at `/sdlc-tech`; §3's role enum currently lists only {mother, reception_admin, nanuna}.
