---
story_id: us_service_catalog
services: [scheduling]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§5 Booking", "§M Entities & schema (SERVICES, BOOKINGS)", "§M+1 Money model", "§M+2 Audit requirements"]
---

# Context Pack — us_service_catalog

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: scheduling

### Relevant Entities
- **`SERVICES`** (this story creates the table) — treatment catalog.
  - `id uuid PK`
  - `name text NOT NULL` (trimmed, non-empty)
  - `category service_category NOT NULL` — enum `hair | nail | facial | wellness`
  - `default_duration_min int NOT NULL` — **hint only** (§5); CHECK > 0
  - `price_gel numeric(10,2) NOT NULL` — **VAT-inclusive** (§M+1); CHECK > 0
  - `active boolean NOT NULL DEFAULT true` — soft-delete flag (D-1)
  - `created_at`, `updated_at timestamptz`
- **`BOOKINGS`** (read-only here; owned by scheduling, created in the booking stories) — references `service_id`; never orphaned by a catalog delete (deactivate only).
- **`public.audit_log`** (shared, created in `us_mother_signup`) — `actor_user_id`, `action`, `entity`, `entity_id`, `before`, `after`, `created_at`.

### Relevant Workflows (§5 — Booking; catalog management)
- Create / edit / deactivate / reactivate a treatment in the catalog (`reception_admin`).
- Delete = **deactivate** (`active = false`), never hard-delete when referenced by `BOOKINGS` (D-1).
- Catalog edits do **not** re-price existing bookings (price captured at render by billing — D-2).
- The active set is what the booking form (`us_book_appointment`, `us_walk_in_booking`) offers (AC-4).

### Invariants That Apply
- `category ∈ {hair, nail, facial, wellness}` (enum + Zod); invalid rejected, no row (EDGE-1).
- `price_gel > 0`, GEL, VAT-inclusive — the final charged amount (EDGE-2, §M+1).
- `default_duration_min` is a hint; never fixes a booking slot (§5).
- Never hard-delete; `DELETE` ⇒ `active = false` (D-1); inactive rows stay referenceable (EDGE-3).
- Catalog edits never retroactively re-price existing `BOOKINGS` (D-2).
- Only `reception_admin` mutates the catalog (§3); guard + RLS.
- Every mutation writes `AUDIT_LOG` with before/after (§M+2).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| scheduling → identity | identity service | JWT `app_metadata.role` | `RolesGuard` + RLS authorize `reception_admin` for catalog writes (§3). |
| scheduling → billing | billing service | (none in this story) | The `service` LINE_ITEM is priced at render by billing on `booking.done` (D-2, OOS-4) — not implemented here. |
