---
story_id: us_providers_rooms
status: draft
author: tech-architect
created: 2026-06-26
services:
  - scheduling
sensitivity: false
verdict: ready
complexity: small
services_modified: [scheduling]
services_read: [identity]
service_description_review_needed: yes
---

# Tech Design — Manage providers & rooms

## Summary

The `scheduling` module gains CRUD over the two **bookable resources** the no-double-book rule checks
against (§M+3.1): **`PROVIDERS`** (treatment staff — no logins in v1, §3) and **`ROOMS`** (spaces). It
mirrors `us_service_catalog` exactly in shape — **delete = deactivate** (`active = false`, never
hard-delete when referenced by `BOOKINGS` — D-1), `reception_admin`-only via guard + RLS (§3), and full
`AUDIT_LOG` before/after (§M+2). The only structural deltas: a provider carries a `category` (rooms do
not, per spec AC-2), **duplicate display names are allowed** (rows are `id`-distinct — EDGE-3, so **no**
unique constraint on `name`), and deactivation **does not cascade-cancel** future bookings — they are
surfaced to the operator instead (EDGE-1). The exclusion-constraint availability math itself lives in
the booking stories (OOS-4); this story only maintains the resource rows and the `active` flag those
constraints and availability computations read.

## Proposed Approach

- **NestJS `scheduling` module** exposes `/v1/scheduling/providers` and `/v1/scheduling/rooms`; a
  `RolesGuard` restricts every route to `reception_admin` (JWT `app_metadata.role`, §3).
- **Create provider** (`POST /providers`): validate `name` (non-empty) + `category` (recognised
  treatment category); insert `PROVIDERS` row `active = true`; `AUDIT_LOG provider.created`. (AC-1)
- **Create room** (`POST /rooms`): validate `name` (non-empty); insert `ROOMS` row `active = true`;
  `AUDIT_LOG room.created`. Rooms have **no category** (AC-2, UX-D4). (AC-2)
- **Edit** (`PATCH /providers/:id` | `PATCH /rooms/:id`): partial update (provider `name`/`category`;
  room `name`); `AUDIT_LOG provider.updated` / `room.updated` with before/after. (AC-3)
- **Deactivate** (`DELETE /providers/:id` | `DELETE /rooms/:id`): set `active = false` (soft); never
  hard-delete (D-1). `AUDIT_LOG *.deactivated`. **Does not cascade-cancel** future `booked` bookings —
  they keep their reference and are surfaced for rescheduling (EDGE-1). The deactivated resource is
  excluded from availability + new bookings (enforcement at booking time lives in the booking stories;
  this story sets the flag). (AC-4, AC-5)
- **Reactivate** (`POST /providers/:id/activate` | `POST /rooms/:id/activate`): `active = true`;
  `AUDIT_LOG *.reactivated`. (AC-6)
- **Duplicate names allowed (EDGE-3):** no unique constraint on `name`; resources are identified by
  `id`, so two providers/rooms may share a display name without colliding in availability math.
- **Category enforcement deferred (Q-1 / OOS-2):** provider `category` is descriptive metadata in v1;
  the slot picker does not restrict providers to matching service categories.
- **Drizzle** models `PROVIDERS`, `ROOMS`, and the shared `provider_category` enum (reuse
  `service_category` for symmetry — see D-2) + RLS policies, emitted to `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// Providers share the treatment-category vocabulary with services (D-2)
export const ProviderCategory = z.enum(['hair', 'nail', 'facial', 'wellness']);
export type ProviderCategory = z.infer<typeof ProviderCategory>;

// POST /v1/scheduling/providers
export const CreateProviderRequest = z.object({
  name: z.string().trim().min(1),       // EDGE-4 (blank rejected)
  category: ProviderCategory,           // EDGE-2 (invalid rejected); metadata only in v1
});
export type CreateProviderRequest = z.infer<typeof CreateProviderRequest>;
export const UpdateProviderRequest = CreateProviderRequest.partial().refine(
  (o) => Object.keys(o).length > 0, { message: 'at least one field required' },
);

// POST /v1/scheduling/rooms  — rooms have no category (AC-2)
export const CreateRoomRequest = z.object({
  name: z.string().trim().min(1),       // EDGE-4 (blank rejected)
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequest>;
export const UpdateRoomRequest = CreateRoomRequest; // single field, required

// Read models
export interface Provider {
  id: string; name: string; category: ProviderCategory; active: boolean;
  createdAt: string; updatedAt: string;
}
export interface Room {
  id: string; name: string; active: boolean; createdAt: string; updatedAt: string;
}

// GET /v1/scheduling/providers?status=active|inactive|all  (default active) — likewise rooms
export interface ListProvidersResponse { providers: Provider[]; }
export interface ListRoomsResponse { rooms: Room[]; }
```

### Invariants

- A provider has a `name` (non-empty) + a `category ∈ {hair,nail,facial,wellness}`; a room has only a non-empty `name` (AC-2, EDGE-2, EDGE-4).
- **Duplicate display names are allowed** — resources are `id`-distinct; no unique constraint on `name` (EDGE-3).
- A resource is **never hard-deleted** when referenced; `DELETE` sets `active = false` (D-1). Inactive resources keep their `id`; existing `BOOKINGS` stay valid (AC-5).
- Deactivation **does not cascade-cancel** future bookings — they are surfaced to the operator (EDGE-1).
- Inactive resources are excluded from availability + new bookings (booking-time enforcement; this story owns the flag) (AC-4/AC-5).
- Only `reception_admin` may mutate providers/rooms (§3); guard + RLS.
- Every mutation writes `AUDIT_LOG` with before/after (§M+2).
- Provider `category` is descriptive in v1 — no provider↔service category enforcement (Q-1 / OOS-2).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.providers` | add | Bookable staff resources; soft-delete via `active`. No logins (§3). |
| `public.rooms` | add | Bookable space resources; soft-delete via `active`. |
| `public.audit_log` | (shared) | From `us_mother_signup`; this story appends `provider.*` / `room.*` rows. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| providers | id | uuid | no | gen_random_uuid() | PK |
| providers | name | text | no | — | non-empty; **not** unique (EDGE-3) |
| providers | category | service_category (enum) | no | — | reuse the services enum (D-2) |
| providers | active | boolean | no | true | soft-delete flag (D-1) |
| providers | created_at | timestamptz | no | now() | |
| providers | updated_at | timestamptz | no | now() | |
| rooms | id | uuid | no | gen_random_uuid() | PK |
| rooms | name | text | no | — | non-empty; **not** unique (EDGE-3) |
| rooms | active | boolean | no | true | soft-delete flag (D-1) |
| rooms | created_at | timestamptz | no | now() | |
| rooms | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| providers | (active) | btree | filter the bookable resource set (AC-5) |
| rooms | (active) | btree | filter the bookable resource set (AC-5) |

### Migration steps

1. Reuse `service_category` enum (created in `us_service_catalog`); if `us_providers_rooms` migrates first, create it here instead. — reversible: `DROP TYPE` (only if unused).
2. `CREATE TABLE public.providers (...)` (**no** unique on `name`) — reversible: `DROP TABLE`.
3. `CREATE TABLE public.rooms (...)` (**no** unique on `name`) — reversible: `DROP TABLE`.
4. Indexes on `providers(active)`, `rooms(active)` — reversible: `DROP INDEX`.
5. Enable RLS on both: `SELECT` to any authenticated user (booking form reads active resources); `INSERT/UPDATE` restricted to `reception_admin` via `auth.jwt() -> 'app_metadata' ->> 'role'`; service-role bypass. — reversible: disable RLS / drop policies.

## Test Charter

### Happy path
- Create a provider with valid `name` + `category` ⇒ `PROVIDERS` row `active = true`, `AUDIT_LOG provider.created`. (AC-1)
- Create a room with valid `name` ⇒ `ROOMS` row `active = true`, `AUDIT_LOG room.created`; no category field. (AC-2)
- Edit a provider's `name`/`category` and a room's `name` ⇒ rows updated, `AUDIT_LOG *.updated` with before/after. (AC-3)
- Deactivate a provider and a room ⇒ `active = false`, `AUDIT_LOG *.deactivated`, rows still present. (AC-4)
- Reactivate ⇒ `active = true`, `AUDIT_LOG *.reactivated`, available again. (AC-6)
- List `status=active|inactive|all` filters correctly for both resource types. (AC-4/AC-5/AC-6 list semantics)

### Boundary / edge cases
- Deactivating a provider/room with future `booked` `BOOKINGS` ⇒ soft-deactivate succeeds; the future bookings keep their reference and are **not** cascade-cancelled; the operator is shown the count. (EDGE-1)
- Invalid provider `category` ⇒ rejected (Zod + DB enum), no row. (EDGE-2)
- Two providers (and two rooms) with the **same name** ⇒ both created as distinct `id` rows; no uniqueness error; availability math keys on `id` not `name`. (EDGE-3) — **explicit "duplicate name allowed" assertion.**
- Blank / missing `name` on provider or room ⇒ rejected, no row. (EDGE-4)

### Failure modes
- `DELETE` never hard-deletes: after deactivate the row still resolves by `id` with `active = false`. (D-1, AC-5)
- A non-`reception_admin` (mother / nanuna / anon) attempting any mutation ⇒ 403 by guard; RLS blocks the data-layer write. (§3)
- Mutating a non-existent provider/room id ⇒ 404, no audit row.

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| identity (auth/role) | real (local Supabase JWT) | guard reads `app_metadata.role`; reception_admin vs others |
| Supabase RLS | real (local `supabase start`) | data-layer reception_admin write rule for both tables |
| Booking availability (§M+3.1) | none here | OOS-4 — the exclusion-constraint math lives in the booking stories; this story only sets `active` |

## Threat Model

**Sensitivity flag:** false

Provider/room rows are non-PII reference data (providers are resources, not users — no logins, §3); no
credentials, no money, no PII, no new integration. The only risk is unauthorized mutation, mitigated by
the `reception_admin` guard + RLS ⇒ not security-sensitive per the tech-architect criteria.

### Assets at risk
- Resource integrity (the availability denominator). A wrongly hard-deleted resource would orphan bookings; a wrongly cascade-cancelled deactivation would silently drop appointments.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Non-operator mutates resources | low | med | `RolesGuard` (reception_admin) + RLS write policy; audited |
| Hard-delete orphans `BOOKINGS` | low | med | No hard-delete path — DELETE soft-deactivates (D-1) |
| Deactivation silently drops future bookings | low | med | No cascade-cancel; future bookings surfaced to the operator (EDGE-1) |

### Controls required
- `RolesGuard` = `reception_admin` on all mutating routes; RLS write policy mirrors it.
- Audit every provider/room mutation with before/after (§M+2).
- No unique constraint on `name` (EDGE-3) — uniqueness would break the spec's id-distinct rule.

## Risks

### RISK-1 (low): Booking-time exclusion of inactive resources lives elsewhere
AC-4/AC-5's *rejection of bookings/availability against an inactive resource* is enforced in the
booking stories. Blast radius: a stale form. Mitigation: booking stories re-check `active = true` at
availability + insert; this story owns the flag.

### RISK-2 (low): No provider↔service category enforcement (Q-1)
v1 leaves provider↔service matching to operator judgment (OOS-2). Blast radius: a hair provider could
be booked for a nail service. Mitigation: deferred (Q-1); `category` is captured now as the key a future
filter would use.

## Non-Functional Requirements
- **NFR-1**: Resource CRUD + list endpoints p95 < 300ms (small tables).
- **NFR-2**: A deactivate must be visible to the availability/booking path within one request cycle (no caching that hides AC-5).

## Dependencies
- **DEP-1**: `audit_log` table + §M+2 audit utility (from `us_mother_signup`).
- **DEP-2**: identity JWT `app_metadata.role` (§3) for guard/RLS.
- **DEP-3**: `service_category` enum — shared with `us_service_catalog` (whichever migrates first creates it, D-2).

## Decisions Log

### D-1: Delete = deactivate when referenced
**Chosen: soft-deactivate (`active = false`)**
Rationale (per locked decision + spec D-1): providers/rooms are the resources `BOOKINGS` reference; hard-delete would orphan historical and future bookings. `DELETE` sets `active = false`.
Considered and rejected: hard delete (orphans `BOOKINGS.provider_id`/`room_id`, breaks availability history).

### D-2: Providers reuse the `service_category` enum
**Chosen: one shared treatment-category enum for services and providers**
Rationale: both draw from the same `{hair,nail,facial,wellness}` vocabulary; a single enum keeps a future provider↔service category filter (Q-1) trivially type-aligned.
Considered and rejected: a separate `provider_category` enum (duplicate vocabulary, drift risk); free-text category (invites EDGE-2 invalid values).

### D-3: No unique constraint on resource `name` (EDGE-3)
**Chosen: duplicate display names allowed; resources keyed by `id`**
Rationale (per spec EDGE-3): two providers/rooms may legitimately share a name; uniqueness would falsely collide them in availability math (which keys on `id`).
Considered and rejected: unique-on-name (contradicts EDGE-3, breaks legitimate duplicates).

### D-4: Deactivation does not cascade-cancel future bookings (EDGE-1)
**Chosen: surface future bookings to the operator; leave them booked**
Rationale (per spec EDGE-1): a silent cascade-cancel would drop appointments without the mother's knowledge; the operator should reschedule deliberately.
Considered and rejected: cascade-cancel (silent data loss); block deactivation when bookings exist (too rigid — operator may still want it inactive).

## Challenges back to BA
(none — verdict: ready. Q-1 (provider↔service category enforcement) carried forward as non-blocking
OOS-2; booking-time exclusion of inactive resources noted as RISK-1, enforced by the booking stories.)
