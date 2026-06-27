---
story_id: us_open_visit
title: Open the single visit on arrival
status: needs-design
phase: "§6 — Arrival & visit open"
side: staff
service: billing
entities_touched: [VISITS, AUDIT_LOG]
state_machines_touched: ["VISITS.status (∅ → open)"]
complexity: medium
created_at: 2026-06-26
epic: epic_visit_billing
derived_from: [C5]
---

# Open the single visit on arrival

## User Story
As a **`reception_admin`** (operator, at the desk), I want to open a `VISIT` for a mother when she
arrives, so that every charge for the day — services, metered childcare, café, and retail — has the
single open container to accrue to before anything is posted or settled.

## Context & Business Value
The **visit is the spine** of the whole system (§1): one open container per mother per arrival that
all `LINE_ITEMS` attach to and that settles atomically at close. §6 makes opening the visit an
**explicit reception act** on arrival, and fixes the core invariant — a mother has **at most one
open visit at a time** (§M+3.2). Getting this right is foundational: every other billing story
(post charges, void, close) assumes exactly one open `VISIT` to act on, so the duplicate-open race
is a §M+3 golden race that must be enforced at the database, not just in app code.

## Acceptance Criteria

### AC-1: Opening a visit for a mother with no open visit creates one
**Given** a mother (`USERS` row, `role = mother`) with no `VISITS` row in `status = open`
**When** `reception_admin` opens a visit for that mother
**Then** a `VISITS` row is created with `status = open`, `mother_id` set, `opened_at = now`, `opened_by = the reception_admin`, `closed_at = NULL`, `closed_by = NULL`, and `total_gel = 0`;
**And** an `AUDIT_LOG` `visit.opened` event is written (actor = the reception_admin; before = none, after = the new visit, §M+2);
**And** reception sees the open visit / tab screen for that mother.

### AC-2: Opening when an open visit already exists reuses it (no duplicate)
**Given** a mother who already has a `VISITS` row in `status = open`
**When** `reception_admin` opens a visit for that mother again
**Then** no second `VISITS` row is created; the existing open visit is returned and reception lands on its tab (§6: "attaches new activity to the existing open visit rather than opening a second");
**And** no spurious `visit.opened` `AUDIT_LOG` event is written for the reuse.

### AC-3: The single-open-visit invariant is enforced at the database (§M+3.2)
**Given** the `VISITS` table
**When** any path attempts to create an `open` visit for a mother who already has one
**Then** a **partial-unique constraint** on `(mother_id) WHERE status = 'open'` rejects the second insert — the invariant holds even if two requests race, not by app-level check alone (§M+3.2);
**And** the rejected caller resolves to the existing open visit (AC-2), never a 500.

### AC-4: Only an authorized operator may open a visit
**Given** the open-visit action
**When** it is invoked
**Then** the requester must be a `reception_admin` (operator role, §3); a `mother` or `nanuna` cannot open a visit;
**And** the `mother_id` the visit is opened for is a valid `USERS` row with `role = mother`.

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent open requests for the same mother (the §M+3.2 golden race)
Two reception sessions (or a double-click) submit "open visit" for the same mother simultaneously.
Exactly one `open` `VISITS` row exists afterward; the loser resolves to that same row (AC-2). The
partial-unique constraint (AC-3) — not app logic — is what guarantees this.

### EDGE-2: A prior visit exists but is settled/payment_pending
A mother who has an earlier `VISITS` row in `status = settled` (or `payment_pending`) is a clean
case: those are not `open`, so a new `open` visit is created normally. The constraint scopes only to
`status = 'open'`.

### EDGE-3: Opening for an unknown or non-mother user
Opening a visit for a `mother_id` that does not resolve to a `USERS` row with `role = mother` is
rejected with a clear "unknown mother" error; no `VISITS` row is created.

### EDGE-4: total_gel at open
A freshly opened visit has `total_gel = 0` (or null-until-close per tech); it is only finalized at
close (§10, us_close_visit). This story does not compute any total.

## Out of Scope

- **OOS-1: Closing / settling the visit** — owned by `us_close_visit` (§10).
- **OOS-2: Posting any line item** (service, childcare, café, retail) — owned by `us_post_charges` and the event-driven feeds (§9).
- **OOS-3: Charging the wallet** — money movement is owned by payments (`us_settle_visit`); billing never charges here.
- **OOS-4: Booking / arrival scheduling** — bookings (§5) are owned by scheduling; this story only opens the billing container.

## Flat Screens

| Screen | Purpose |
|---|---|
| Today's arrivals / open-visit action | Reception finds the arriving mother and opens her visit |
| Open visit / tab | The live tab for the open visit (empty at open; line items accrue here later) |
| Already-open notice | Neutral confirmation that an open visit already existed and was reused (AC-2) |

## Decisions log

### D-1: Reception opens the visit explicitly on arrival
**Chosen: explicit reception_admin open action (§6)**

Rationale (per locked product decision): §6 makes visit-open an explicit operator act on arrival —
not auto-created by the first booking or check-in. Keeps the spine under deliberate desk control.

Considered and rejected:
- Auto-open on first activity (booking/check-in) — implicit creation makes ownership of the open
  visit ambiguous and complicates the single-open invariant.

### D-2: Enforce single-open-visit with a partial-unique constraint, not app logic
**Chosen: DB-level partial-unique on `(mother_id) WHERE status = 'open'` (§M+3.2)**

Rationale (per locked product decision): §M+3.2 names this a golden race — concurrent opens must
not create duplicates, and that guarantee must live at the database.

Considered and rejected:
- App-level "check then insert" only — loses to concurrency; a double-click or two sessions create
  two open visits.

### D-3: Re-open of an existing open visit reuses it (idempotent)
**Chosen: reuse the existing open visit, no duplicate, no spurious audit event**

Rationale (per locked product decision): §6 — reception attaches new activity to the existing open
visit. Re-invoking open is a safe no-op that returns the same tab.

Considered and rejected:
- Error on second open — surfaces a constraint violation as a failure to reception for a benign,
  common action (double-click); reuse is the better desk UX.

## Open Questions for Product

- **Q-1: total_gel representation before close.** Whether `VISITS.total_gel` starts at `0` or stays
  `NULL` until finalized at close is a schema detail deferred to `/sdlc-tech`.
- **Q-2: Identifying the arriving mother at the desk.** How reception looks up the mother (booking,
  phone, name search) is a UX concern for `/sdlc-ux`; this spec only requires a valid `mother_id`.
