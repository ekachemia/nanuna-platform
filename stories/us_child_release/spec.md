---
story_id: us_child_release
title: Release to the registered mother only
status: needs-design
phase: "§7 — Child custody (check-in / care / release)"
side: staff
service: childcare
entities_touched: [CUSTODY_RECORDS, CHILDREN, AUDIT_LOG]
state_machines_touched: ["CUSTODY_RECORDS.status (in_care → released)"]
complexity: medium
created_at: 2026-06-26
epic: epic_childcare_custody
derived_from: [C6]
---

# Release to the registered mother only

## User Story
As a **reception_admin** or **nanuna** (staff), I want to release a child only after the
registered mother confirms pickup, so that a child is never handed to the wrong person and the
chain of custody closes safely — which in turn triggers childcare metering.

## Context & Business Value
**Mother-only release** is a safety-critical rule of the §1 design fact: a child is released to the
**registered mother only** (§7, §M+3.5). Closing the **CUSTODY_RECORD** stamps the authoritative
`check_out_at` that §8 metering depends on, and it is the precondition that lets the visit close
(§10 — close is blocked while any child is still in care). Every release is audited as a
safety event (§M+2).

## Acceptance Criteria

### AC-1: Release closes the in_care custody record to released
**Given** a `CUSTODY_RECORDS` row with `status = in_care` for a child
**When** the release is completed after mother confirmation (AC-2)
**Then** that row is updated to `status = released` with `check_out_at = now` (in_care → released);
**And** an `AUDIT_LOG` `childcare.custody.released` event is written (who confirmed, which child, when — §M+2).

### AC-2: Release requires the registered mother's app-confirm
**Given** a child is `in_care`
**When** the registered mother confirms pickup in her app, producing a **PIN or QR** that she shows to reception
**Then** reception validates that confirmation token against the child's registered `mother_id` (§3) and only then completes the release (§M+3.5);
**And** the confirmation is bound to that specific child's `mother_id` — a confirmation for a different mother/child does not authorize this release.

### AC-3: No other path releases a child
**Given** any release attempt without a valid mother app-confirm token
**When** reception tries to complete the release
**Then** the release is **refused** — no path other than the mother-confirmed path releases a child (§M+3.5);
**And** the custody record stays `in_care`; no `check_out_at` is written.

### AC-4: Release triggers childcare metering
**Given** a custody record is released (AC-1)
**When** `check_out_at` is stamped
**Then** childcare metering is triggered for that record (`metered_minutes` / `billed_gel` and the `childcare` `LINE_ITEMS` entry are computed by `us_childcare_metering`, §8); this story emits the released signal and hands off the money math.

### AC-5: Each child is released independently
**Given** a mother has two children `in_care`
**When** she picks up one child
**Then** only that child's `CUSTODY_RECORDS` row is released; the other stays `in_care` and continues to meter (§7 — each child has its own custody record).

## Edge Cases & Negative Scenarios

### EDGE-1: Wrong-mother / mismatched confirmation token
A confirmation token belonging to a different mother (or a different child) is presented. The
release is refused per AC-3; the mismatch attempt is auditable (§M+2). The child stays `in_care`.

### EDGE-2: Double / concurrent release of the same record
Two release requests for the same `in_care` record arrive at once. Exactly one transitions
`in_care → released` and stamps `check_out_at`; the second is a no-op against an already-`released`
record (every check-in has exactly one matching check-out — §M+3.3). No double metering results.

### EDGE-3: Release attempted on an already-released / non-existent record
Releasing a record that is already `released` (or has no `in_care` record) shows a neutral
"already released" state; no second `check_out_at` and no duplicate audit event.

### EDGE-4: Expired / reused mother confirmation token
A PIN/QR that has expired or was already consumed for this pickup does not authorize a release;
treated as AC-3 refusal. (TTL/single-use specifics deferred to tech — see Q-1.)

## Out of Scope

- **OOS-1: Check-in & Nanuna assignment** — owned by `us_child_checkin_assign` (§7).
- **OOS-2: Computing metered minutes + the childcare line item** — owned by `us_childcare_metering` (§8); this story only stamps `check_out_at` and emits the released signal.
- **OOS-3: Visit close / settlement** — owned by billing settlement (§10); release is a precondition for close, not the close itself.
- **OOS-4: Issuing/rendering the mother's PIN/QR confirmation** — the mother-app confirmation issuance is a separate concern; this story validates and consumes it.

## Flat Screens

| Screen | Purpose |
|---|---|
| Pickup / release | Reception enters or scans the mother's PIN/QR confirmation for a specific child |
| Confirmation-mismatch block | Shows the release is refused because the confirmation isn't the registered mother's |
| Release confirmation | Confirms the child is `released`, `check_out_at` stamped, metering triggered |

## Decisions log

### D-1: Release verification = mother app-confirm (PIN or QR)
**Chosen: Mother confirms pickup in-app with a PIN or QR shown to reception, who completes the release**

Rationale (per locked product decision + §M+3.5): mother-only release is enforced by the
registered mother's own app confirmation; reception completes the physical handoff but cannot
release without that confirmation. No other path releases a child.

Considered and rejected:
- Reception unilaterally releases (trust the desk) — breaks the §M+3.5 safety guarantee.
- ID-card check only — not bound to the registered `mother_id` in the system.

### D-2: Release triggers metering
**Chosen: Stamp `check_out_at` and emit `childcare.custody.released`; metering owned by us_childcare_metering**

Rationale (per locked product decision + §8 / Flow 2): metered minutes are computed once from the
authoritative timestamps; this story produces the close + signal, the metering story does the math.

## Open Questions for Product

- **Q-1: Confirmation token TTL & single-use.** PIN/QR expiry and reuse rules (so a stale or reused
  confirmation can't authorize a release) are deferred to tech/security.
- **Q-2: Operator-override release.** §M+3.5 allows "the registered mother (or an authorized
  operator)." Whether an emergency operator-override path exists in v1, and how it's audited, is an
  open product question; v1 default per locked decision is mother-only app-confirm.
