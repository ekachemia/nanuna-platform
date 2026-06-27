---
story_id: us_book_appointment
services: [scheduling]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§5 Booking", "§M Entities & schema (BOOKINGS, SERVICES, PROVIDERS, ROOMS)", "§M+2 Audit requirements", "§M+3.1 No double-booking"]
---

# Context Pack — us_book_appointment

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: scheduling

### Relevant Entities
- **`BOOKINGS`** (this story creates the table) — the booking spine.
  - `id uuid PK`
  - `mother_id uuid NOT NULL` → `auth.users.id` — **session-derived** (§3, AC-6), never client input
  - `service_id`/`provider_id`/`room_id uuid NOT NULL` → services/providers/rooms (must be `active=true` — EDGE-2)
  - `visit_id uuid NULL` → visits — set at arrival (§6); NULL on create
  - `type booking_type NOT NULL` — enum `appointment | walk_in` (`appointment` here)
  - `start_at`, `end_at timestamptz NOT NULL` — CHECK `end_at > start_at` (EDGE-3)
  - `status booking_status NOT NULL DEFAULT 'booked'` — enum `booked | in_progress | done | cancelled | no_show`
  - `cancellation_fee_gel numeric(10,2) NULL` — set by `us_cancel_reschedule`
  - `created_at`, `updated_at timestamptz`
- **`SERVICES` / `PROVIDERS` / `ROOMS`** (read-only here; from `us_service_catalog` / `us_providers_rooms`) — must be `active = true` to book against (EDGE-2).
- **`public.audit_log`** (shared, from `us_mother_signup`).

### The golden race — §M+3.1 (the heart of this story)
No two `BOOKINGS` may overlap on the same `provider_id` **or** the same `room_id` for overlapping
`[start_at, end_at)`, even under concurrency. Enforced by **two Postgres `EXCLUDE` constraints** (via
**`btree_gist`**), each partial on `status IN ('booked','in_progress','done')` (so `cancelled`/`no_show`
never block — AC-2), using **half-open** `tstzrange(start_at, end_at, '[)')` (so adjacent bookings don't
overlap — EDGE-4). The constraint — **not app logic** — is the sole correctness authority (D-2). The
availability read is advisory only (D-5). Concurrency tests MUST use real parallel transactions
(non-skippable; see the `writing-concurrency-tests` skill).

### Relevant Workflows (§5 — Booking)
- Mother self-books a future appointment: validate `end>start`, horizon (≤30d) + lead (≥1h, server-time, D-1), active resources, then INSERT at `booked`, `visit_id=NULL`.
- On a DB `exclusion_violation` (`23P01`) ⇒ return AC-2 "slot unavailable" 409; no row created.
- Emit `scheduling.booking.created`; audit `booking.created`.

### Invariants That Apply
- `mother_id` session-derived only (§3, AC-6); mother reads only her own bookings (RLS).
- No double-book on provider or room (DB `EXCLUDE`, §M+3.1, AC-2); cancelled/no_show don't block.
- Half-open ranges → adjacent bookings allowed (EDGE-4); `end_at > start_at` (EDGE-3).
- `start_at ∈ [now()+1h, now()+30d]` for appointments (D-1, AC-4).
- Resources must be `active=true` at insert (EDGE-2).
- `type='appointment'`, `status='booked'`, `visit_id=NULL`, `cancellation_fee_gel=NULL` on create (AC-1).
- Booking never gated on a child profile — childcare optional (AC-5).
- Audit `booking.created` (§M+2).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| scheduling → identity | identity service | JWT `sub` + `app_metadata.role` | `mother_id` from session; RLS own-row reads (§3, AC-6). |
| scheduling → billing | billing service | event `scheduling.booking.done` | billing creates the `service` LINE_ITEM at render (OOS-3) — not implemented here; this story emits `scheduling.booking.created`. |
| scheduling → notifications | notifications service | event `scheduling.booking.created` | confirmation/reminder email owned by notifications (OOS-4) — not rendered here. |
| scheduling (internal) | services/providers/rooms | `active` flag read | EDGE-2 active-resource check at insert. |
