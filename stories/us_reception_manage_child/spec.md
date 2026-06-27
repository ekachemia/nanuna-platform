---
story_id: us_reception_manage_child
title: Reception manages a child profile at the desk
status: needs-design
phase: "§4 — Onboarding & profiles"
side: staff
service: profiles
entities_touched: [CHILDREN, AUDIT_LOG]
state_machines_touched: ["CHILDREN.archived_at (active → archived)"]
complexity: small
created_at: 2026-06-26
epic: epic_child_profiles
derived_from: [C2]
---

# Reception manages a child profile at the desk

## User Story
As a **`reception_admin`** (operator), I want to create and edit a child's profile on a mother's
behalf at check-in, so that a mother arriving without a complete profile can still have her child
safely taken into care — with the same required fields, sensitivity rules, and audit trail as
self-service, but with **me** recorded as the actor (§3, §M+2).

## Context & Business Value
Not every mother will have entered her child's profile before arriving; reception is the operator
backbone that acts on behalf of customers at the desk (§2, §3, §4: "`reception_admin` may create/edit
a profile on a mother's behalf"). This unblocks the §7 check-in flow — a Nanuna needs the child's
allergies/medical notes/special needs before supervising. The profile content rules are identical to
self-service (`us_create_child_profile` / `us_edit_child_profile`); what differs is **authorization**
(an operator acting cross-mother, allowed by §3) and **attribution**: the `AUDIT_LOG` actor is the
`reception_admin`, not the mother (§M+2), so the safety/edit trail names who really made the change.

## Acceptance Criteria

### AC-1: Reception creates a profile on a mother's behalf
**Given** an authenticated `reception_admin` and a target mother (`USERS.role = mother`)
**When** reception submits the create-child form for that mother with a `name` and `date_of_birth` (and optional sensitive/care fields)
**Then** a `CHILDREN` row is created with `mother_id` set to the **target mother's** id (§3) — not the operator's;
**And** an `AUDIT_LOG` `child.created` event is written with **actor = the `reception_admin`** (not the mother), sensitive fields redacted (§M+2);
**And** the child becomes available to the §7 check-in flow.

### AC-2: Reception edits a profile on a mother's behalf, audited as the operator
**Given** an authenticated `reception_admin` and an existing `active` `CHILDREN` row
**When** reception edits any field (including the sensitive `allergies`, `medical_notes`, `photo`)
**Then** the `CHILDREN` row is updated under the same validation rules as self-service;
**And** an `AUDIT_LOG` `child.updated` event records **before/after** state for sensitive-field changes with **actor = the `reception_admin`** (§M+2), sensitive values redacted.

### AC-3: Required fields, optionality, and sensitivity match self-service
**Given** reception managing a profile at the desk
**When** the profile is created or edited
**Then** required = `name` + `date_of_birth`; optional = `allergies`, `medical_notes`, `special_needs`, `preferences`, `photo`;
**And** `allergies`, `medical_notes`, `photo_url` are handled as **sensitive child health data** (restricted display, redacted in audit — §4, §M+2), exactly as in `us_create_child_profile` / `us_edit_child_profile`.

### AC-4: Only operator roles may manage a profile cross-mother
**Given** the desk-management path
**When** the requester is a `reception_admin` (or otherwise authorized operator per §3)
**Then** the cross-mother create/edit is permitted;
**And** a request from a non-operator (e.g. a `mother` trying to manage another mother's child, or a `nanuna`) is rejected by authorization (§3) — no read or write occurs.

### AC-5: Archiving on a mother's behalf follows the same soft-delete rules
**Given** reception managing an existing profile
**When** reception archives it
**Then** the soft-delete/archive rules of `us_edit_child_profile` apply (set `archived_at`, retain the row, hidden from normal views, blocked while the child is `in_care`);
**And** the `AUDIT_LOG` `child.archived` actor is the `reception_admin` (§M+2).

## Edge Cases & Negative Scenarios

### EDGE-1: Wrong mother selected at the desk
If reception attaches a profile to the wrong mother, the child is owned by the wrong `mother_id`
(§3) — a real safety/privacy risk. The flow must require explicit selection/confirmation of the
target mother; correcting a mis-attached child is itself an audited edit. (Re-parenting mechanics
deferred to tech — flagged as Q-1.)

### EDGE-2: Target mother account does not exist yet
If the mother has no `USERS` account, there is no `mother_id` to own the child. Reception must
resolve/create the mother account first (owned by identity / `us_mother_signup`) — this story does
not create accounts. Out of scope here; see OOS-3.

### EDGE-3: Concurrent edits by reception and the mother
The mother (self-service) and reception may edit the same profile around the same time. Last-write
plus the §M+2 before/after audit trail records each change and its distinct actor; concrete
conflict handling (e.g. optimistic concurrency) deferred to tech (Q-2).

### EDGE-4: Operator attribution must not be spoofable
The `AUDIT_LOG` actor must be the authenticated operator from the session — never a client-supplied
actor id — so the desk trail cannot be forged (§M+2, §3 "derived from the session, never client
input").

### EDGE-5: Nanuna attempting to manage a profile
A `nanuna` is an authorized **reader** of her assigned children (§7) but not an editor of profiles;
a write attempt by a `nanuna` is rejected by authorization (AC-4).

## Out of Scope

- **OOS-1: Mother self-service create/edit/archive** — owned by `us_create_child_profile` and `us_edit_child_profile`; this story is the desk (staff) variant.
- **OOS-2: Check-in / Nanuna assignment / what a Nanuna sees** — owned by the childcare epic (§7).
- **OOS-3: Creating the mother's account** — owned by identity (`us_mother_signup` / staff provisioning); this story assumes the mother account exists.
- **OOS-4: Hard delete / right-to-erasure** — not in v1 (same as `us_edit_child_profile`).

## Flat Screens

| Screen | Purpose |
|---|---|
| Desk: find/select mother | Reception locates the target mother before managing her child |
| Desk: add child form | Same required/optional fields, on the selected mother's behalf |
| Desk: edit child form | Pre-filled edit of an existing child (sensitive-aware) |
| Desk: archive confirmation | Archive on behalf, with the in-care block (AC-5) |
| Actor/attribution indicator | Makes clear the change is recorded as the operator, on the mother's behalf |

## Decisions log

### D-1: Audit actor is the operator, not the mother
**Chosen: `AUDIT_LOG` actor = the `reception_admin` for desk-managed changes**

Rationale (per human): §M+2 requires the trail to name who actually made the change; when reception
acts on a mother's behalf, the operator — not the mother — is the actor, so the safety/edit trail is
truthful and non-repudiable.

Considered and rejected:
- Record the mother as actor — misrepresents who made the change; breaks accountability.

### D-2: Field rules, optionality, and sensitivity reuse self-service
**Chosen: identical required/optional fields and §M+2 sensitivity handling as `us_create_child_profile` / `us_edit_child_profile`**

Rationale (per human): §4 says reception "may create/edit a profile on a mother's behalf" — same
data, different actor; reusing the rules avoids drift between the desk and self-service paths.

### D-3: Cross-mother access is an operator privilege, not a tenancy break
**Chosen: `reception_admin` is explicitly authorized to manage profiles across mothers (§3)**

Rationale (per human): §3 authorizes operator roles to read/act across mothers within their duties;
the child is still owned by the target mother's `mother_id` — the operator only acts on her behalf.

Considered and rejected:
- Mother-scoped only (no operator path) — contradicts §4 and blocks the desk check-in flow.

## Open Questions for Product

- **Q-1: Re-parenting / fixing a mis-attached child (EDGE-1).** The exact mechanism to move a child
  to the correct mother (and how it is audited) is deferred to tech.
- **Q-2: Concurrent-edit conflict handling (EDGE-3).** Whether to use optimistic concurrency / a
  last-write policy between reception and mother edits is a tech decision.
