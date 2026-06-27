---
story_id: us_childcare_metering
title: Meter childcare into a charge
status: needs-design
phase: "§8 — Metered childcare billing"
side: system
service: childcare
entities_touched: [CUSTODY_RECORDS, LINE_ITEMS, VISITS, AUDIT_LOG]
state_machines_touched: ["VISITS.status (close blocked while in_care, §10)"]
complexity: medium
created_at: 2026-06-26
epic: epic_childcare_custody
derived_from: [C7]
---

# Meter childcare into a charge

## User Story
As the **system**, I want to compute each child's childcare time exactly once at release and post
it as a charge on the mother's open visit, so that childcare is billed accurately per the §8 rules
and the mother settles one correct tab — without a child ever being double-billed or a visit
closing while a child is still in care.

## Context & Business Value
This is the **C7** half of the §1 design fact: the same **CUSTODY_RECORD** that is the safety chain
of custody is also the childcare meter. Metering must be **exactly-once** off the authoritative
`check_in_at` / `check_out_at` timestamps (§M+3.4) and obey the §8 increment rules (per hour, round
up to 30 min, 30-min minimum, per child). The resulting `childcare` `LINE_ITEM` lands on the
mother's open **VISIT** (owned by billing), feeding the §10 settlement. A child still in care must
**block visit close** (§10) so no childcare time is ever lost.

## Acceptance Criteria

### AC-1: Metered minutes are computed once at release
**Given** a `CUSTODY_RECORDS` row transitions `in_care → released` with authoritative `check_in_at` and `check_out_at`
**When** metering runs
**Then** `CUSTODY_RECORDS.metered_minutes` is computed **exactly once** from those timestamps (§M+3.4) and `billed_gel` is set from the configured hourly rate (§M+1);
**And** re-running metering for an already-metered record is a no-op (idempotent) — the value is not recomputed or re-billed.

### AC-2: Time is billed per hour, rounded up to 30 min, minimum 30 min
**Given** a custody duration of actual elapsed minutes
**When** `metered_minutes` is computed
**Then** the billed time is **rounded up to the next 30 minutes** (e.g. 1h05m → 90 min) with a **minimum of 30 minutes** even if the actual time is shorter (§8, §M+1);
**And** `billed_gel` = metered hours × the configured per-child hourly rate, VAT-inclusive (§M+1).

### AC-3: A childcare line item is created on the mother's open visit
**Given** `metered_minutes` and `billed_gel` are computed for a released record
**When** metering completes
**Then** a `childcare` `LINE_ITEMS` row is created on the mother's open `VISITS` with `source_ref` = the custody record id, a human-readable `description`, and `amount_gel = billed_gel` (cross-service: the line item is **owned by billing**, childcare emits `childcare.custody.released` per Flow 2);
**And** an `AUDIT_LOG` money event is written for the charge (§M+2).

### AC-4: Each child meters and bills independently
**Given** two children of one mother were in care
**When** each is released
**Then** each produces its **own** `metered_minutes` / `billed_gel` and its **own** `childcare` `LINE_ITEMS` row on the visit — two children for one hour = two child-hours (§8, §7).

### AC-5: A child still in care blocks visit close
**Given** the mother's open `VISITS` has any `CUSTODY_RECORDS` row still `status = in_care`
**When** `reception_admin` attempts to close the visit
**Then** the close is **blocked** until that child is released (§10); the metered childcare for every child on the visit is therefore guaranteed to be on the tab before settlement. *(Cross-ref billing `us_close_visit` — close enforcement is owned there; this story specifies the childcare-side invariant it relies on.)*

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent / retried metering of the same record (exactly-once, §M+3.4)
Release and a retry both trigger metering for the same record at once. `metered_minutes` is
computed exactly once and exactly one `childcare` `LINE_ITEMS` row is created (idempotency keyed on
the custody record id) — no double charge.

### EDGE-2: Sub-minimum duration
A child in care for under 30 minutes (e.g. 12 min) is billed the **30-minute minimum** per AC-2;
zero/near-zero durations never produce a free or negative charge.

### EDGE-3: Exactly-on-boundary duration
A duration landing exactly on a 30-min boundary (e.g. 60m00s) bills that exact bucket (60 min), not
the next one up — only times *over* a boundary round up.

### EDGE-4: Missing or non-monotonic timestamps
If `check_out_at` is absent or precedes `check_in_at`, metering does not produce a charge and the
condition is surfaced/audited (data-integrity guard); metering relies on authoritative timestamps
from `us_child_release`, never on client-supplied durations.

## Out of Scope

- **OOS-1: Stamping `check_out_at` / closing custody** — owned by `us_child_release` (§7); metering consumes its authoritative timestamps.
- **OOS-2: The childcare hourly rate value** — a priced/configured value (§M+1, human-owned); this story reads it, it does not set it.
- **OOS-3: Settling the visit / charging the wallet** — owned by billing settlement + payments (§10); this story only posts the line item.
- **OOS-4: Enforcing the visit-close block in billing** — owned by billing `us_close_visit`; AC-5 specifies the childcare-side invariant it depends on.

## Flat Screens

| Screen | Purpose |
|---|---|
| (System / non-UI) | Metering runs on release; no dedicated operator screen of its own |
| Visit tab — childcare line item | The `childcare` `LINE_ITEMS` row appears on the mother's visit tab (rendered by billing) |
| Close-blocked notice | Reception sees that visit close is blocked because a child is still `in_care` |

## Decisions log

### D-1: Compute metered minutes once from authoritative timestamps
**Chosen: Exactly-once computation keyed on the custody record (idempotent), off `check_in_at`/`check_out_at`**

Rationale (per locked product decision + §M+3.4): metered time is computed once from the
authoritative timestamps; retries never recompute or re-bill.

### D-2: Per hour, round up to 30 min, minimum 30 min, per child
**Chosen: 30-min round-up increment, 30-min floor, billed per child independently**

Rationale (per locked product decision + §8 / §M+1): matches the domain billing rule exactly; each
child meters independently (two children for one hour = two child-hours).

### D-3: Childcare line item is owned by billing
**Chosen: childcare emits `childcare.custody.released`; billing creates the `childcare` `LINE_ITEM` on the open visit**

Rationale (per locked product decision + service_mapping Flow 2): billing owns the visit spine and
all line items; childcare is a producer that feeds it. Cross-service dependency noted.

### D-4: A child in care blocks visit close
**Chosen: Close is blocked while any custody record on the visit is `in_care` (§10)**

Rationale (per locked product decision + §10): guarantees all childcare time is metered onto the tab
before settlement; safety release stays an explicit act.

## Open Questions for Product

- **Q-1: Childcare hourly rate.** The per-child hourly rate is an OPEN priced value (§M+1,
  human-owned); metering reads it once it is set.
- **Q-2: Metering at release vs at visit close.** §8 says "at release (or at visit close)." v1 per
  locked decision meters **at release**; whether a fallback metering pass runs at close for any
  edge case is deferred to tech.
