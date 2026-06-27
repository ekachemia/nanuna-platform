---
story_id: us_edit_child_profile
title: Edit or archive a child profile
status: needs-design
phase: "§4 — Onboarding & profiles"
side: customer
service: profiles
entities_touched: [CHILDREN, AUDIT_LOG]
state_machines_touched: ["CHILDREN.archived_at (active → archived)"]
complexity: small
created_at: 2026-06-26
epic: epic_child_profiles
derived_from: [C2]
---

# Edit or archive a child profile

## User Story
As a **mother** (customer, self-service), I want to update my child's profile fields and to remove a
profile I no longer need (archive it), so that the safety-critical information the assigned Nanuna
relies on stays accurate (§4, §7) — while the historical records that reference that child stay
intact.

## Context & Business Value
A child's allergies, medical notes, and care preferences change over time; stale data on a
safety-critical profile is a hazard (§4, §7). Editing keeps the source of truth current, and §M+2
requires that edits — especially to sensitive fields — are audited **with before/after state**.
Removal is modeled as **soft-delete / archive only** because other entities reference the child:
`CUSTODY_RECORDS` (the safety chain + childcare meter, §M, §7) and, through them, the `LINE_ITEMS`
on past visits (§M, §8). A hard delete would orphan that history, so v1 archives instead — hiding the
child from normal views while preserving referential history.

## Acceptance Criteria

### AC-1: Editing any field updates the profile
**Given** an authenticated mother who owns an `active` `CHILDREN` row
**When** she changes one or more fields (`name`, `date_of_birth`, `allergies`, `medical_notes`, `special_needs`, `preferences`, `photo`)
**Then** the `CHILDREN` row is updated with the new values (photo as `photo_url`);
**And** the same required/optional and validation rules as creation apply (name + DOB required and valid);
**And** the change is scoped to her own children only (§3, `mother_id` from the session).

### AC-2: Edits to sensitive fields are audited with before/after state
**Given** a mother editing a sensitive field (`allergies`, `medical_notes`, or `photo`)
**When** the update is saved
**Then** an `AUDIT_LOG` `child.updated` event is written recording **before** and **after** state for the changed fields (§M+2);
**And** the sensitive values themselves are redacted/referenced — the audit captures *that* and *which field* changed, not the raw health data (§M+2 redaction).

### AC-3: Archiving a profile is a soft-delete that preserves history
**Given** an `active` `CHILDREN` row that may be referenced by `CUSTODY_RECORDS` / past `LINE_ITEMS`
**When** the mother archives the profile
**Then** `CHILDREN.archived_at` is set (active → archived) — the row is **not** physically deleted;
**And** an `AUDIT_LOG` `child.archived` event is written (actor = the mother, §M+2);
**And** existing `CUSTODY_RECORDS` and the `LINE_ITEMS` history that reference the child still resolve to it.

### AC-4: Archived profiles are hidden from normal views
**Given** an archived `CHILDREN` row
**When** the mother views her children list (or selects a child to check in, in normal flows)
**Then** the archived child is **not** shown among active children;
**And** it is excluded from default selectable lists, while remaining retrievable for historical record displays.

### AC-5: Archive is blocked or warned while the child is in care
**Given** a `CHILDREN` row with an open (`in_care`) `CUSTODY_RECORD` (§M, §7)
**When** the mother attempts to archive it
**Then** the archive is refused with a clear message that the child is currently in care and must be released first (§7 / §10 safety discipline);
**And** no `archived_at` is set.

## Edge Cases & Negative Scenarios

### EDGE-1: Editing another mother's child (ownership violation)
A request to edit/archive a `CHILDREN` row not owned by the authenticated mother is rejected
(authorization, §3) — no read or write occurs and nothing about the other child is revealed.

### EDGE-2: Archiving an already-archived profile (idempotency)
Archiving a child that is already `archived` is idempotent: a neutral "already archived" result; no
second `archived_at` write and no duplicate `AUDIT_LOG` entry.

### EDGE-3: Non-sensitive-only edit still records an audit entry
An edit touching only non-sensitive fields (e.g. `preferences`) still writes a `child.updated`
audit entry per §M+2 ("child-profile edits"), but the before/after emphasis (and redaction) of AC-2
applies specifically to sensitive fields.

### EDGE-4: Clearing a previously-set sensitive field
Blanking an existing `allergies` / `medical_notes` value is a meaningful, audited change (before =
prior value reference, after = empty) — not a no-op — because losing a known allergy note is
safety-relevant.

### EDGE-5: Restoring an archived profile
Whether a mother can un-archive (restore) a child in v1 is undecided; the default behavior is
archive-only with no self-serve restore (handled by reception/support if needed). Flagged as Q-2.

## Out of Scope

- **OOS-1: Creating a profile** — owned by `us_create_child_profile`.
- **OOS-2: Reception editing/archiving on a mother's behalf** — owned by `us_reception_manage_child`.
- **OOS-3: Hard delete / right-to-erasure** — explicitly not in v1 (see Q-1); v1 is archive-only.
- **OOS-4: Custody / check-out flows** referenced by the AC-5 block — owned by the childcare epic (§7).

## Flat Screens

| Screen | Purpose |
|---|---|
| Child profile view | Read view of one child (sensitive-aware); entry point to edit/archive |
| Edit child form | Same fields as create, pre-filled; inline validation |
| Archive confirmation | Confirms intent to archive; explains the child is hidden but history kept |
| Archive-blocked notice | "Child is currently in care — release before archiving" (AC-5) |
| Archived state indicator | Shows a child is archived where historical records reference it |

## Decisions log

### D-1: Removal = soft-delete / archive (no hard delete in v1)
**Chosen: archive only — set `archived_at`, retain the row**

Rationale (per human): `CUSTODY_RECORDS` and past `LINE_ITEMS` reference the child (§M, §7, §8);
hard-deleting would orphan safety + billing history. Archive hides from normal views while keeping
referential integrity.

Considered and rejected:
- Hard delete — breaks history references; loses the safety chain of custody.
- Hide via a UI filter only (no archive state) — no durable, auditable removal signal.

### D-2: Sensitive-field edits audited with before/after
**Chosen: before/after state captured for sensitive-field edits, values redacted**

Rationale (per human): §M+2 explicitly requires child-profile edits — especially allergies/medical
notes/special needs — to be audited with before/after, and sensitive health data redacted in logs.

Considered and rejected:
- Log only "profile edited" with no before/after — fails the §M+2 before/after requirement.

### D-3: Right-to-erasure deferred
**Chosen: defer hard delete / erasure to a later data-protection decision**

Rationale (per human): erasure interacts with Georgian data-protection retention rules (§Constraints)
and the §M+2 OPEN retention period; out of scope for v1, logged as Q-1.

## Open Questions for Product

- **Q-1: Right-to-erasure (hard delete).** A genuine erasure path (vs. archive) must be reconciled
  with data-protection obligations and the §M+2 OPEN retention period — a data-protection decision
  for a later phase (§Constraints).
- **Q-2: Self-serve restore of an archived child.** Whether a mother can un-archive herself, or
  whether restore is reception/support-only, is undecided (EDGE-5).
