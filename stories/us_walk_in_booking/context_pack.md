---
story_id: us_walk_in_booking
services: [scheduling]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§5 Booking", "§6 Arrival & visit open", "§M Entities & schema (BOOKINGS)", "§M+2 Audit requirements", "§M+3.1 No double-booking"]
---

# Context Pack — us_walk_in_booking

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: scheduling

### Relevant Entities
- **`BOOKINGS`** (reused; table + constraints created in `us_book_appointment`) — this story adds the
  walk-in insert path. A walk-in row: `type = 'walk_in'`, `status = 'in_progress'` (D-1),
  `visit_id = NULL` (binds to the open visit at arrival — §6, billing/OOS-3), `mother_id` =
  the arriving mother (server-resolved, §3). Columns + enums identical to `us_book_appointment`.
- **`SERVICES`/`PROVIDERS`/`ROOMS`** (read-only) — must be `active = true` (EDGE-3).
- **`public.audit_log`** (shared, from `us_mother_signup`) — actor = the operator.

### The golden race — §M+3.1 (shared with appointments)
Walk-ins use the **same two `EXCLUDE` constraints** as appointments (`bookings_no_provider_overlap`,
`bookings_no_room_overlap`), partial on `status IN ('booked','in_progress','done')`, half-open
`tstzrange('[)')`. Because the partial `WHERE` includes `in_progress`, a walk-in **respects** and
**blocks** overlapping appointments and walk-ins alike — **one constraint space** (EDGE-1, AC-2).
Concurrency tests MUST use real parallel transactions and MUST include a **cross-type** race (walk-in
vs appointment) on both provider and room (non-skippable; see `writing-concurrency-tests`).

### Relevant Workflows (§5/§6 — Booking; on-arrival)
- `reception_admin` creates an on-arrival walk-in for a chosen mother: validate `end>start` + active
  resources + `motherId` is a `mother`-role user, then INSERT at `type='walk_in'`, `status='in_progress'`.
- **No** 1h-lead / 30-day-horizon (D-2, AC-4) — only no-double-book + active checks apply.
- On `exclusion_violation` (`23P01`) ⇒ AC-2 "resource busy" 409; no row.
- Emit `scheduling.booking.created`; audit `booking.created` (actor = operator).

### Invariants That Apply
- Actor `reception_admin` (§3); operator is the audit actor.
- `mother_id` server-resolved + validated (`role='mother'`), never the operator's session, never a spoofable field (§3, D-3).
- `type='walk_in'`, `status='in_progress'`, `visit_id=NULL` on create (D-1, AC-1).
- Shared `EXCLUDE` constraint space with appointments (EDGE-1, §M+3.1, AC-2); cancelled/no_show don't block.
- No horizon/lead for walk-ins (D-2, AC-4); `end_at > start_at` (EDGE-3); resources `active=true` (EDGE-3).
- Childcare optional (AC-5). Audit `booking.created` (§M+2).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| scheduling → identity | identity service | JWT `app_metadata.role` + users lookup | reception_admin guard; `mother_id` resolved/validated server-side (§3). |
| scheduling → billing | billing service | visit binding + event `scheduling.booking.done` | walk-in binds to the open visit at arrival (§6); `service` LINE_ITEM created by billing on render (OOS-3) — not implemented here. |
| scheduling (internal) | `us_book_appointment` | shared `BOOKINGS` + `EXCLUDE` constraints | hard dependency (DEP-1): the no-double-book guarantee is the appointment story's constraints. |
