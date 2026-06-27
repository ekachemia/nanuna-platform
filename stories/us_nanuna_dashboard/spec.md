---
story_id: us_nanuna_dashboard
title: Caregiver dashboard
status: needs-design
phase: "§7 — Child custody (check-in / care / release)"
side: staff
service: childcare
entities_touched: [CUSTODY_RECORDS, CHILDREN, AUDIT_LOG]
state_machines_touched: []
complexity: small
created_at: 2026-06-26
epic: epic_childcare_custody
derived_from: [C11]
---

# Caregiver dashboard

## User Story
As a **nanuna** (caregiver), I want a dashboard of only the children currently assigned to me — with
their allergies, medical notes, and special needs — so that I can care for them safely without
seeing other caregivers' children or any billing data.

## Context & Business Value
The caregiver dashboard makes the §7 care phase usable: a Nanuna sees only her **assigned**
(`in_care`) children, with the safety-critical sensitive child data (allergies / medical notes /
special needs / preferences) she needs to keep them safe. The §3 tenancy spine demands this view be
**scoped strictly to her assignments** — a Nanuna must not see other caregivers' children, other
mothers' data, or billing. This is the read surface over the `CUSTODY_RECORDS` the check-in story
created.

## Acceptance Criteria

### AC-1: A Nanuna sees only her assigned in-care children
**Given** a `nanuna` is authenticated
**When** she opens her dashboard
**Then** the list is exactly the `CHILDREN` whose current `CUSTODY_RECORDS` row has `status = in_care` **and** `nanuna_id` = her id — scoped strictly to her assignments (§7, §3);
**And** released children and children assigned to other Nanunas do not appear.

### AC-2: Safety-critical child data is surfaced for her children
**Given** a child appears on the Nanuna's dashboard
**When** she views that child
**Then** the child's `allergies`, `medical_notes`, `special_needs`, and `preferences` (read from `CHILDREN` / profiles) are shown — sensitive child health data per §4, authorized for the assigned Nanuna (§7).

### AC-3: A Nanuna cannot see another Nanuna's children
**Given** a child is `in_care` but assigned to a different `nanuna`
**When** the Nanuna requests that child (list or direct fetch)
**Then** access is denied — the query is scoped by her own id derived from the session, never client input (§3); no other Nanuna's child data is returned.

### AC-4: A Nanuna can log a care activity entry
**Given** a child on the Nanuna's dashboard is `in_care`
**When** she logs a care activity (e.g. a short note)
**Then** an activity-log entry is recorded for that child against her id and timestamp (kept simple — activity log entries), and it is auditable (§M+2).

### AC-5: A Nanuna has no access to billing
**Given** an authenticated `nanuna`
**When** she uses the dashboard
**Then** no `VISITS`, `LINE_ITEMS`, wallet, or any billing/money data is exposed to her — the dashboard is care-only (§3 role scoping).

## Edge Cases & Negative Scenarios

### EDGE-1: No children currently assigned
A Nanuna with no `in_care` assignments sees a clean empty state, not an error and not other
caregivers' children.

### EDGE-2: A child is released mid-session
When a child the Nanuna is viewing is released (status → `released`), that child drops off her
dashboard on refresh; she no longer has access to its sensitive data once it is no longer assigned.

### EDGE-3: Direct-id access to a non-assigned child (IDOR)
The Nanuna fetches a child id she is not currently assigned to. Access is denied per AC-3 regardless
of how the id is supplied (no leak via guessed ids — §3 scoping enforced server-side).

### EDGE-4: A reassigned child appears under the correct Nanuna only
If a child's `in_care` record is associated with one Nanuna, the child appears only on that Nanuna's
dashboard — never on two dashboards at once (one `in_care` record per child, §M+3.3).

## Out of Scope

- **OOS-1: Check-in / assignment** — owned by `us_child_checkin_assign` (§7); the dashboard reads the resulting assignments.
- **OOS-2: Release** — owned by `us_child_release` (§7).
- **OOS-3: Editing child profile data** (allergies/medical) — owned by profiles; the dashboard is read-only over `CHILDREN`.
- **OOS-4: Any billing/visit/money view** — explicitly excluded by AC-5 (§3 role scoping).

## Flat Screens

| Screen | Purpose |
|---|---|
| Nanuna dashboard | List of the Nanuna's currently assigned `in_care` children |
| Child care card | One child's allergies / medical notes / special needs / preferences (read-only) |
| Log care activity | Add a simple activity-log note for an assigned child |
| Empty state | Shown when the Nanuna has no children currently in care |

## Decisions log

### D-1: Strictly assignment-scoped view
**Chosen: A Nanuna sees only her own `in_care` assignments, scoped server-side by session id**

Rationale (per locked product decision + §3 / §7): a Nanuna sees only her assigned children; the
scope is derived from the session, never client input — no cross-caregiver or cross-mother access.

Considered and rejected:
- Show all in-care children to all Nanunas — violates §3 scoping and §4 sensitive-data restriction.

### D-2: Surface allergies/medical/special-needs to the assigned Nanuna
**Chosen: Show the safety-critical child data on the care card**

Rationale (per locked product decision + §4 / §7): allergies/medical notes are safety-critical and
explicitly authorized for the assigned Nanuna and reception.

### D-3: Activity logging kept simple
**Chosen: Lightweight activity-log entries (note + actor + timestamp), auditable**

Rationale (per locked product decision): keep care logging simple in v1 — entries the Nanuna adds,
auditable per §M+2.

### D-4: No billing access
**Chosen: Dashboard exposes no billing/visit/money data to the Nanuna**

Rationale (per locked product decision + §3): the `nanuna` role is care-only; billing is reception's
concern.

## Open Questions for Product

- **Q-1: Activity-log richness.** v1 keeps activity entries to simple notes; whether structured
  categories (feeding, nap, incident) are needed later is deferred to product.
- **Q-2: Activity-log entity.** No dedicated activity table exists in §M yet; whether entries live on
  a new table or as `AUDIT_LOG` entries is a tech decision (flagged so it isn't lost).
