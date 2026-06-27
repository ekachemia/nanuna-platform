---
story_id: us_child_checkin_assign
title: Check-in & assign a Nanuna (ratio-capped)
status: needs-design
phase: "§7 — Child custody (check-in / care / release)"
side: staff
service: childcare
entities_touched: [CUSTODY_RECORDS, CHILDREN, VISITS, AUDIT_LOG]
state_machines_touched: ["CUSTODY_RECORDS.status (→ in_care)"]
complexity: medium
created_at: 2026-06-26
epic: epic_childcare_custody
derived_from: [C6]
---

# Check-in & assign a Nanuna (ratio-capped)

## User Story
As a **reception_admin** or **nanuna** (staff), I want to check a child in and have the system
assign an available caregiver, so that the child enters supervised care under a verified chain of
custody and the childcare meter starts running on the mother's open visit.

## Context & Business Value
Check-in opens the **CUSTODY_RECORD** that is the heart of Nanuna's §1 design fact — it is *both*
the safety chain of custody *and* the childcare billing meter. It must attach to the mother's
single open **VISIT** (§6), enforce the **ratio cap** that keeps care safe (§7, §M+3.6), guarantee
a child is never in two places at once (§M+3.3), and surface the child's safety-critical allergies
and medical notes (§4) to whoever is caring for the child. Everything in §8 metering downstream is
computed from the `check_in_at` timestamp this story writes.

## Acceptance Criteria

### AC-1: Check-in opens an in_care custody record on the mother's open visit
**Given** a child with a profile in `CHILDREN` whose mother has exactly one `open` `VISITS` row
**When** a `reception_admin` or `nanuna` checks the child in
**Then** a `CUSTODY_RECORDS` row is created with `status = in_care`, `check_in_at = now`, `child_id`, `mother_id` (denorm for scoping, §3), and `visit_id` set to the mother's open visit;
**And** an `AUDIT_LOG` `childcare.custody.checked_in` event is written (actor, which child, which Nanuna, when — §M+2).

### AC-2: A Nanuna is auto-assigned from the under-capacity pool
**Given** check-in is requested for a child
**When** the custody record is opened
**Then** the system **auto-selects** the next `nanuna` whose current count of `in_care` records is below the ratio cap and sets `CUSTODY_RECORDS.nanuna_id` to that caregiver (§7 — "assignment auto-selects the next under-capacity Nanuna");
**And** the assignment is recorded in `AUDIT_LOG` (who/which child/which Nanuna/when, §M+2).

### AC-3: Assignment past the ratio cap is blocked
**Given** every active `nanuna` already holds the configured maximum of **2** `in_care` children (ratio cap 1:2, §7)
**When** check-in is requested
**Then** the check-in is **blocked** with a "no caregiver available — ratio cap reached" message;
**And** no `CUSTODY_RECORDS` row is created and no Nanuna is assigned past capacity (§M+3.6).

### AC-4: A child already in care cannot be checked in again
**Given** a `CUSTODY_RECORDS` row already exists for the child with `status = in_care`
**When** a second check-in is requested for the same child
**Then** the second check-in is rejected — at most one `in_care` record per `child_id` (§M+3.3);
**And** no duplicate custody record is created.

### AC-5: Each of a mother's children gets its own custody record
**Given** a mother with two children present and Nanuna capacity available
**When** both children are checked in
**Then** **two independent** `CUSTODY_RECORDS` rows are created (one per `child_id`, each with its own assignment), both attached to the same open `VISITS` row (§7 — "each child has its own custody record and meters independently").

### AC-6: The assigned Nanuna can read the child's safety-critical data
**Given** a child has been checked in and assigned to a Nanuna
**When** that Nanuna views the child
**Then** the child's `allergies`, `medical_notes`, `special_needs`, and `preferences` (read from `CHILDREN` / profiles) are surfaced to that Nanuna (§7), scoped strictly to her assignment (§3) — sensitive child health data (§4).

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent assignments to the last open slot (ratio-cap race, §M+3.6)
Two check-ins are submitted simultaneously and both would assign the *same* Nanuna who has exactly
one slot left. A DB-level guarantee (not app-level counting alone) must ensure only one succeeds;
the other is re-routed to another under-capacity Nanuna or blocked per AC-3.

### EDGE-2: Concurrent double check-in of the same child (custody integrity, §M+3.3)
Two check-ins for the *same* child arrive at once. A DB-level partial-unique guard (at most one
`in_care` per `child_id`) must ensure exactly one record is created; the loser is rejected per AC-4.

### EDGE-3: No open visit for the mother
Check-in is attempted but the mother has no `open` `VISITS` row (§6). The check-in is refused with a
"open a visit first" message; no custody record is created. (Visit-open is owned by billing, §6.)

### EDGE-4: No caregiver available at all
No active `nanuna` exists or all are at cap. Same outcome as AC-3 — blocked with a clear message;
no orphaned `in_care` record is left behind.

## Out of Scope

- **OOS-1: Release / check-out** — owned by `us_child_release` (§M+3.5).
- **OOS-2: Computing metered minutes or the childcare line item** — owned by `us_childcare_metering` (§8).
- **OOS-3: Opening the visit** — owned by billing arrival/visit-open (§6); this story requires an existing open visit.
- **OOS-4: Editing child profile data** (allergies/medical) — owned by profiles; this story only reads `CHILDREN`.

## Flat Screens

| Screen | Purpose |
|---|---|
| Child check-in | Pick the mother's present child(ren); confirm open visit; trigger check-in |
| Auto-assignment result | Shows which Nanuna each child was assigned to (or the cap-reached block) |
| Ratio-cap / no-caregiver block | Explains check-in is blocked because no under-capacity Nanuna is available |
| In-care confirmation | Confirms child(ren) now `in_care` with assigned caregiver(s) and check-in time |

## Decisions log

### D-1: Nanuna assignment is automatic
**Chosen: System auto-assigns the next under-capacity Nanuna**

Rationale (per locked product decision): reception should not have to pick a caregiver; the system
selects the next caregiver below the ratio cap (§7).

Considered and rejected:
- Manual reception pick from a list — more desk friction; risks human error against the cap.

### D-2: Ratio cap = 2 children per Nanuna (1:2), enforced under concurrency
**Chosen: Hard cap of 2, DB-enforced**

Rationale (per locked product decision + §7 resolution): the Nanuna-to-child ratio cap is **2**;
assignment past the cap is blocked, including under concurrency (§M+3.6) — two simultaneous
assignments must not both exceed the cap. Enforced at the DB, not just app code.

Considered and rejected:
- App-level counting only — loses the §M+3.6 race; rejected.

### D-3: One in_care record per child
**Chosen: At most one `in_care` `CUSTODY_RECORDS` per `child_id`**

Rationale (per locked product decision + §M+3.3): custody integrity — a child cannot be checked in
twice concurrently.

## Open Questions for Product

- **Q-1: Ratio-cap configurability.** §7 calls the 1:2 cap "configurable." v1 ships the value 2;
  where the configurable value lives (env / settings table) is deferred to tech.
- **Q-2: Auto-assignment tie-breaking.** When several Nanunas are under cap, the selection rule
  (fewest current children, round-robin, longest-idle) is deferred to tech; AC-2 only requires
  *an* under-capacity caregiver.
