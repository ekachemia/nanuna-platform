---
story_id: us_create_child_profile
title: Create a child profile
status: needs-design
phase: "§4 — Onboarding & profiles"
side: customer
service: profiles
entities_touched: [CHILDREN, AUDIT_LOG]
state_machines_touched: []
complexity: small
created_at: 2026-06-26
epic: epic_child_profiles
derived_from: [C2]
---

# Create a child profile

## User Story
As a **mother** (customer, self-service), I want to create a profile for my child capturing her
name and date of birth — and optionally allergies, medical notes, special needs, preferences, and a
photo — so that when she is in Nanuna's care the assigned Nanuna has the safety-critical information
needed to look after her.

## Context & Business Value
The child profile is the source of truth the childcare epic reads when a Nanuna is assigned (§4, §7).
It captures the **sensitive child health data** (allergies, medical notes, photo — §4, §M+2) that
keeps a child safe in care. The profile is owned by exactly one mother (the `mother_id` spine, §3:
one mother → many children), so creation establishes the mother↔child ownership link that every
downstream `CUSTODY_RECORDS` read depends on. Capturing only name + DOB as required keeps the door
low for a busy mother while still allowing the rich, sensitive detail that supervision benefits from.

## Acceptance Criteria

### AC-1: Creating a profile with the required fields succeeds
**Given** an authenticated mother
**When** she submits the create-child form with a `name` and a `date_of_birth`
**Then** a `CHILDREN` row is created with `mother_id` set to the authenticated mother's id (derived from the session, never client input — §3);
**And** the optional sensitive/non-sensitive fields (`allergies`, `medical_notes`, `special_needs`, `preferences`, `photo_url`) are left null/empty when not supplied;
**And** an `AUDIT_LOG` `child.created` event is written (actor = the mother), with sensitive fields redacted per §M+2;
**And** the new child appears in the mother's list of children.

### AC-2: Optional sensitive and care fields are captured when supplied
**Given** an authenticated mother creating a profile
**When** she additionally provides `allergies`, `medical_notes`, `special_needs`, `preferences`, and/or a `photo`
**Then** the `CHILDREN` row stores each supplied value (the photo as a `photo_url` reference);
**And** the `allergies`, `medical_notes`, and `photo_url` values are treated as **sensitive child health data** — redacted/referenced (never raw) in the `AUDIT_LOG` entry (§M+2).

### AC-3: The profile is owned by, and scoped to, the creating mother
**Given** a created `CHILDREN` row
**When** any read of that child is performed for the customer side
**Then** it is scoped by the authenticated mother's `mother_id` (§3) — a mother only ever sees her own children;
**And** the only non-mother readers are authorized operators (the assigned Nanuna + reception), per §4/§7.

### AC-4: Name and date of birth are required and validated
**Given** the create-child form
**When** the mother submits with a missing/blank `name` or a missing/invalid `date_of_birth` (e.g. a future date)
**Then** creation is rejected with an inline validation message identifying the offending field;
**And** no `CHILDREN` row is created.

### AC-5: A mother may create multiple children
**Given** a mother who already has one or more `CHILDREN` rows
**When** she creates another child profile
**Then** a new independent `CHILDREN` row is created under the same `mother_id` (§3: one mother → many children), with no limit imposed in v1.

## Edge Cases & Negative Scenarios

### EDGE-1: Future or implausible date of birth
A `date_of_birth` in the future (or implausibly old) is rejected by validation; the profile is not
created. Exact plausibility bounds deferred to tech (flagged so they aren't forgotten).

### EDGE-2: Two children with the same name
A mother may legitimately have two children with the same `name` (e.g. similar names, or re-entry).
Name is **not** unique; both rows are created and disambiguated by id (and DOB/photo in the UI).

### EDGE-3: Photo upload fails or is oversized/unsupported
If the photo upload fails or the file is too large / an unsupported type, the rest of the profile is
still created (photo is optional, AC-1); the mother sees a non-blocking "photo not saved" notice and
can retry. Concrete size/type limits deferred to tech.

### EDGE-4: Oversized free-text in sensitive fields
Very long `allergies` / `medical_notes` / `special_needs` / `preferences` text is bounded by a
field length limit (value deferred to tech); over-limit input is rejected inline, not silently
truncated.

### EDGE-5: Sensitive data must never leak into the audit trail
The `AUDIT_LOG` `child.created` entry must record that a child was created (and by whom) **without**
storing raw allergy/medical/photo values — references/redaction only (§M+2). A regression that logs
raw values is a defect.

## Out of Scope

- **OOS-1: Editing or archiving a profile** — owned by `us_edit_child_profile`.
- **OOS-2: Reception creating a profile on a mother's behalf** — owned by `us_reception_manage_child` (this story is mother self-service).
- **OOS-3: Check-in / custody / what a Nanuna sees** — owned by the childcare epic (§7); this story only authors the durable profile.
- **OOS-4: Hard delete / right-to-erasure of a profile** — not in v1 (see `us_edit_child_profile` Q on data-protection).

## Flat Screens

| Screen | Purpose |
|---|---|
| Children list | The mother's children; entry point with an "add child" action |
| Add child form | Required name + DOB; optional allergies, medical notes, special needs, preferences, photo |
| Photo upload control | Pick/capture a child photo (optional; in-form) |
| Create success / profile view | Confirms the child was added; shows the saved (sensitive-aware) profile |
| Validation error state | Inline messages for missing/invalid required fields |

## Decisions log

### D-1: Required vs optional fields
**Chosen: required = name + date_of_birth; optional = allergies, medical_notes, special_needs, preferences, photo**

Rationale (per human): keep creation low-friction (name + DOB only) while allowing the
safety-critical detail to be added when the mother has it. Matches the §4 / §M (`CHILDREN`) field set.

Considered and rejected:
- All §4 fields required — too much friction at signup-adjacent onboarding; blocks busy mothers.
- Name only required — DOB is needed to inform future ratio/room rules (§4) and is cheap to capture.

### D-2: Sensitivity handling for child health data
**Chosen: allergies, medical_notes, photo treated as sensitive (§M+2) — redacted in audit, restricted display**

Rationale (per human): §4 designates allergies/medical notes/special needs/photo as a child's
sensitive health data; §M+2 mandates redaction in logs and restricted display (mother + authorized
operators only).

Considered and rejected:
- Treat the profile as ordinary data — violates §4/§M+2 for child health data.

### D-3: Ownership model
**Chosen: one mother → many children, `mother_id` from the session**

Rationale (per human): §3 makes `mother_id` the tenancy spine; the owning mother is resolved from
the authenticated session, never from client input.

## Open Questions for Product

- **Q-1: Photo storage + retention.** Where the photo lives (object storage vs. DB blob) and its
  retention are tech/stack decisions (§M+4 / §Constraints); the §M+2 retention period is also OPEN.
- **Q-2: Plausibility bounds for DOB and length limits for free-text fields.** Concrete values
  deferred to the tech stage.
