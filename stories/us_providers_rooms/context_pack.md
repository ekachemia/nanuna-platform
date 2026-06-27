---
story_id: us_providers_rooms
services: [scheduling]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§5 Booking", "§M Entities & schema (PROVIDERS, ROOMS, BOOKINGS)", "§M+2 Audit requirements", "§M+3.1 No double-booking"]
---

# Context Pack — us_providers_rooms

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: scheduling

### Relevant Entities
- **`PROVIDERS`** (this story creates the table) — bookable staff resources; **no logins in v1** (§3).
  - `id uuid PK`
  - `name text NOT NULL` (non-empty; **not** unique — EDGE-3)
  - `category service_category NOT NULL` — enum `hair | nail | facial | wellness` (shared with services, D-2); descriptive metadata in v1 (Q-1)
  - `active boolean NOT NULL DEFAULT true` — soft-delete flag (D-1)
  - `created_at`, `updated_at timestamptz`
- **`ROOMS`** (this story creates the table) — bookable space resources.
  - `id uuid PK`, `name text NOT NULL` (non-empty; **not** unique — EDGE-3), `active boolean NOT NULL DEFAULT true`, timestamps. **No category** (AC-2).
- **`BOOKINGS`** (read-only here) — references `provider_id` + `room_id`; never orphaned by a resource delete (deactivate only); never cascade-cancelled by a deactivate (EDGE-1).
- **`public.audit_log`** (shared, from `us_mother_signup`) — `actor_user_id`, `action`, `entity`, `entity_id`, `before`, `after`, `created_at`.

### Relevant Workflows (§5 — Booking; resource management)
- Create / edit / deactivate / reactivate providers and rooms (`reception_admin`).
- Delete = **deactivate** (`active = false`), never hard-delete when referenced (D-1).
- Deactivation **does not cascade-cancel** future bookings — they are surfaced for rescheduling (EDGE-1).
- The active providers + rooms are the resources the no-double-book exclusion constraints (§M+3.1) check against in the booking stories (AC-5).

### Invariants That Apply
- Provider = non-empty `name` + valid `category`; room = non-empty `name` only (AC-2, EDGE-2, EDGE-4).
- Duplicate display names allowed; resources keyed by `id` (EDGE-3) — **no unique constraint on `name`**.
- Never hard-delete; `DELETE` ⇒ `active = false` (D-1); inactive rows stay referenceable (AC-5).
- Deactivation never cascade-cancels future bookings (EDGE-1).
- Inactive resources excluded from availability + new bookings (booking-time enforcement; this story owns the flag) (AC-4/AC-5).
- Only `reception_admin` mutates resources (§3); guard + RLS.
- Every mutation writes `AUDIT_LOG` with before/after (§M+2).
- Provider `category` is descriptive in v1 — no provider↔service enforcement (Q-1 / OOS-2).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| scheduling → identity | identity service | JWT `app_metadata.role` | `RolesGuard` + RLS authorize `reception_admin` for resource writes (§3). |
| scheduling (internal) | booking stories | §M+3.1 exclusion constraints | The availability/no-double-book math reads `active` providers/rooms; enforcement lives in `us_book_appointment` / `us_walk_in_booking` (OOS-4), not here. |
