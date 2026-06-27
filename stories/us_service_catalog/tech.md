---
story_id: us_service_catalog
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

# Tech Design — Manage the service catalog

## Summary

The `scheduling` module gains a thin CRUD surface over **`SERVICES`** — the treatment catalog every
booking selects from. The whole story is small and turns on two locked rules: **delete = deactivate**
(`active = false`, never a hard `DELETE`, because `BOOKINGS.service_id` references the row — D-1) and
**catalog edits never re-price existing bookings** (the `service` LINE_ITEM is priced at render by
billing, not from the live catalog — D-2). Authorization is **`reception_admin`-only** via a NestJS
role guard reading the JWT `app_metadata.role` (the §3 spine); Supabase **RLS** on `SERVICES` enforces
the same at the data layer so a stray client cannot mutate the catalog. Every create / update /
deactivate / reactivate writes an `AUDIT_LOG` row with before/after state (§M+2). Prices are stored as
the **VAT-inclusive** `price_gel` (§M+1) — no separate tax math here.

## Proposed Approach

- **NestJS `scheduling` module** exposes the catalog endpoints under `/v1/scheduling/services`; a
  `RolesGuard` restricts every route to `reception_admin` (reads the JWT `app_metadata.role`, §3).
- **Create** (`POST /v1/scheduling/services`): validate `name`, `category ∈ {hair,nail,facial,wellness}`,
  `default_duration_min` (positive int, hint only), and `price_gel` (> 0, GEL, VAT-inclusive); insert a
  `SERVICES` row with `active = true`; write `AUDIT_LOG service.created` (before = null, after = row).
- **Edit** (`PATCH /v1/scheduling/services/:id`): partial update of `name` / `category` /
  `default_duration_min` / `price_gel`; write `AUDIT_LOG service.updated` with before/after. **No
  re-pricing of existing `BOOKINGS`** — the catalog price is a current default only (D-2); the
  in-flight booking price is captured at render by billing (cross-service, OOS-4).
- **Deactivate** (`DELETE /v1/scheduling/services/:id`): set `active = false` (soft); never hard-delete
  (D-1). Write `AUDIT_LOG service.deactivated` (active → inactive). Historical `BOOKINGS` keep their
  `service_id` and remain valid (EDGE-3).
- **Reactivate** (`POST /v1/scheduling/services/:id/activate`): set `active = true`; write
  `AUDIT_LOG service.reactivated`.
- **Bookable-set rule (AC-4):** the booking stories filter on `active = true`; a `service` LINE_ITEM /
  `BOOKINGS` insert against an inactive service is rejected. The *enforcement at booking time* lives in
  `us_book_appointment` / `us_walk_in_booking`; this story sets the `active` flag and exposes the
  filtered list. Stated here as an invariant; the booking-side rejection test belongs to those stories.
- **Drizzle** models `SERVICES` + the `service_category` enum and the shared `audit_log`; RLS policies
  and the enum are emitted as SQL into `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
export const ServiceCategory = z.enum(['hair', 'nail', 'facial', 'wellness']);
export type ServiceCategory = z.infer<typeof ServiceCategory>;

// POST /v1/scheduling/services
export const CreateServiceRequest = z.object({
  name: z.string().trim().min(1),
  category: ServiceCategory,
  defaultDurationMin: z.number().int().positive(), // hint only (§5)
  priceGel: z.number().positive(),                 // VAT-inclusive (§M+1)
});
export type CreateServiceRequest = z.infer<typeof CreateServiceRequest>;

// PATCH /v1/scheduling/services/:id  — all fields optional, at least one required
export const UpdateServiceRequest = CreateServiceRequest.partial().refine(
  (o) => Object.keys(o).length > 0,
  { message: 'at least one field required' },
);
export type UpdateServiceRequest = z.infer<typeof UpdateServiceRequest>;

// Canonical read model
export interface Service {
  id: string;            // uuid
  name: string;
  category: ServiceCategory;
  defaultDurationMin: number; // hint only
  priceGel: number;           // VAT-inclusive, GEL
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

// GET /v1/scheduling/services?status=active|inactive|all  (default active)
export interface ListServicesResponse { services: Service[]; }
```

### Invariants

- `category` is always one of `{hair, nail, facial, wellness}` (DB enum + Zod); an invalid value is rejected, no row written (EDGE-1).
- `price_gel > 0`, GEL, **VAT-inclusive** — the final charged amount, no separate tax line (EDGE-2, §M+1).
- `default_duration_min` is a **hint only**; it seeds the booking form and never fixes a slot (§5).
- A service is **never hard-deleted**; `DELETE` sets `active = false` (D-1). Inactive services keep their `id` and stay referenceable by historical `BOOKINGS` (EDGE-3).
- Catalog edits **never retroactively re-price** existing `BOOKINGS` (D-2) — booking price is captured at render (billing).
- Only `reception_admin` may create / edit / (de)activate a service (§3); enforced by guard + RLS.
- Every create / update / deactivate / reactivate writes `AUDIT_LOG` with before/after (§M+2).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.services` | add | Treatment catalog; soft-delete via `active`. |
| `public.audit_log` | (shared) | Created in `us_mother_signup`; this story appends `service.*` rows. No change if already present. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| services | id | uuid | no | gen_random_uuid() | PK |
| services | name | text | no | — | trimmed, non-empty |
| services | category | service_category (enum) | no | — | enum: hair, nail, facial, wellness |
| services | default_duration_min | int | no | — | hint only (§5); CHECK > 0 |
| services | price_gel | numeric(10,2) | no | — | VAT-inclusive (§M+1); CHECK > 0 |
| services | active | boolean | no | true | soft-delete flag (D-1) |
| services | created_at | timestamptz | no | now() | |
| services | updated_at | timestamptz | no | now() | bumped on edit |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| services | (active) | btree | filter the bookable set (AC-4) fast |
| services | (category) | btree | category filtering in the catalog/booking UI |

### Migration steps

1. `CREATE TYPE service_category AS ENUM ('hair','nail','facial','wellness');` — reversible: `DROP TYPE`.
2. `CREATE TABLE public.services (...)` with `CHECK (price_gel > 0)` + `CHECK (default_duration_min > 0)` — reversible: `DROP TABLE`.
3. Indexes on `(active)` and `(category)` — reversible: `DROP INDEX`.
4. Enable RLS on `public.services`: `SELECT` allowed to any authenticated user (active set is read by mothers via the booking form); `INSERT/UPDATE` restricted to `reception_admin` (`auth.jwt() -> 'app_metadata' ->> 'role' = 'reception_admin'`); service role bypass. — reversible: disable RLS / drop policies.
5. (No new `audit_log` migration — created in `us_mother_signup`; if absent, fall back to the table defined there.)

## Test Charter

### Happy path
- Create a service with valid `name`, `category`, positive `default_duration_min`, positive `price_gel` ⇒ `SERVICES` row with `active = true`, price stored VAT-inclusive, `AUDIT_LOG service.created` (before null, after row). (AC-1)
- Edit a service's `name`/`category`/`default_duration_min`/`price_gel` ⇒ row updated, `AUDIT_LOG service.updated` with before/after; no existing `BOOKINGS` touched. (AC-2)
- Deactivate an active service ⇒ `active = false`, `AUDIT_LOG service.deactivated`, row still present and referenceable. (AC-3)
- Reactivate an inactive service ⇒ `active = true`, `AUDIT_LOG service.reactivated`, reappears in the active list. (AC-5)
- List with `status=active` returns only active rows; `status=inactive` only inactive; `status=all` both. (AC-3/AC-5 list semantics)

### Boundary / edge cases
- `category` outside the enum ⇒ rejected (Zod + DB enum), no row written. (EDGE-1)
- `price_gel` of 0, negative, or non-numeric ⇒ rejected by Zod and the DB CHECK; no row. (EDGE-2)
- `price_gel` exactly at a valid minimum (e.g. 0.01) passes; price stored to 2 dp. (EDGE-2 boundary)
- Deactivating a service that has existing `BOOKINGS` ⇒ soft-deactivate succeeds; the bookings keep `service_id` and remain valid. (EDGE-3)
- Editing price/duration of a service with future `booked` `BOOKINGS` ⇒ catalog updated only; existing bookings unchanged (informational note, not blocked). (EDGE-4, D-2)

### Failure modes
- `DELETE` never hard-deletes: after deactivate the row still exists (`SELECT` by id returns it with `active = false`). (D-1)
- A non-`reception_admin` (mother / nanuna / anon) attempting create/edit/deactivate ⇒ 403 by guard; RLS also blocks a direct data-layer write. (§3)
- Edit / deactivate of a non-existent service id ⇒ 404, no audit row.
- Audit rows never contain anything sensitive (catalog data is non-PII; assert action + entity + before/after shape). (§M+2)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| identity (auth/role) | real (local Supabase JWT) | guard reads `app_metadata.role`; test with reception_admin vs other roles |
| Supabase RLS | real (local `supabase start`) | data-layer enforcement of the reception_admin write rule |
| billing (render pricing) | none here | OOS-4 — the `service` LINE_ITEM is priced by billing at render (D-2), out of scope |

## Threat Model

**Sensitivity flag:** false

Catalog data is non-PII, non-money-movement reference data; the only risk surface is unauthorized
mutation, mitigated by the `reception_admin` guard + RLS. No credentials, no PII, no payment data, no
new external integration ⇒ not security-sensitive per the tech-architect criteria.

### Assets at risk
- Catalog integrity (price/availability of bookable services). Wrong prices flow into VAT-inclusive charges downstream — integrity matters even though the data is not secret.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Non-operator mutates the catalog (price tampering) | low | med | `RolesGuard` (reception_admin) + RLS write policy; audited |
| Hard-delete orphans historical `BOOKINGS` | low | med | No hard-delete path exists — DELETE soft-deactivates (D-1) |
| Negative / zero price slips through | low | med | Zod + DB CHECK `price_gel > 0` (EDGE-2) |

### Controls required
- `RolesGuard` = `reception_admin` on all mutating routes; RLS write policy mirrors it.
- DB `CHECK` constraints for price/duration positivity.
- Audit every catalog mutation with before/after (§M+2).

## Risks

### RISK-1 (low): Booking-time enforcement of "inactive ⇒ not bookable" lives elsewhere
AC-4's *rejection of a booking against an inactive service* is enforced in the booking stories, not
here. Blast radius: a stale form could reference a just-deactivated service. Mitigation: the booking
stories re-check `active = true` at insert (documented as their invariant); this story exposes the
filtered list and the flag.

### RISK-2 (low): VAT rate baked into the inclusive price (Q-1)
Prices are VAT-inclusive at 18%; a rate change requires re-entering catalog prices. Blast radius:
catalog data. Mitigation: out of scope for v1 (Q-1); revisit if a stored VAT rate is wanted.

## Non-Functional Requirements
- **NFR-1**: Catalog list + CRUD endpoints p95 < 300ms (simple single-row / small-table ops).
- **NFR-2**: The active-services list is the booking form's source; it must reflect a deactivate within one request cycle (no caching that hides AC-4).

## Dependencies
- **DEP-1**: `audit_log` table + the §M+2 audit utility (first created in `us_mother_signup`).
- **DEP-2**: identity's JWT `app_metadata.role` (the §3 authz spine) must be in place for the guard/RLS.

## Decisions Log

### D-1: Delete = deactivate, never hard-delete
**Chosen: soft-deactivate (`active = false`)**
Rationale (per locked decision + spec D-1): `BOOKINGS.service_id` references the row; hard-delete would orphan history and break audit/billing. `DELETE` sets `active = false`; the row is retained.
Considered and rejected: hard delete (orphans `BOOKINGS`, destroys history).

### D-2: Price captured at render, not retroactive
**Chosen: catalog edits do not re-price existing bookings**
Rationale (per locked decision + spec D-2): the catalog price is a current default; the `service` LINE_ITEM is priced at render by billing, so editing the catalog never changes already-placed bookings.
Considered and rejected: retroactive re-pricing (silently changes a mother's quoted price).

### D-3: Authorization via guard + RLS (defense in depth)
**Chosen: NestJS `RolesGuard` (reception_admin) AND a Supabase RLS write policy**
Rationale: the §3 spine wants role enforcement at the app boundary; RLS is the data-layer backstop so a leaked anon/mother token cannot mutate the catalog.
Considered and rejected: guard-only (no data-layer backstop); RLS-only (loses clean app-level 403s + DTO validation).

## Challenges back to BA
(none — verdict: ready. Q-1 (stored VAT rate) carried forward as non-blocking; the inactive-service
booking rejection (AC-4) is enforced by the booking stories, noted as RISK-1.)
