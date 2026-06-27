---
story_id: us_cafe_retail_catalog
status: draft
author: tech-architect
created: 2026-06-26
services:
  - billing
sensitivity: false
verdict: ready
complexity: small
services_modified: [billing]
services_read: [scheduling, childcare, identity]
service_description_review_needed: yes
---

# Tech Design — Manage café & retail catalog

## Summary

The café/retail catalog is the priced SKU list reception posts to tabs (§9, §M+1). It lives in
**billing**, not scheduling, because café/retail are un-scheduled SKUs (service_mapping decision,
D-1). This story is straightforward CRUD on **`CATALOG_ITEMS`** with two integrity rules that matter:
**(1) deactivate, never hard-delete** — when an item is referenced by `LINE_ITEMS.source_ref`,
removal sets `active = false` so historical charges keep a valid catalog row (AC-3/EDGE-1, D-2); and
**(2) non-retroactive pricing** — a price edit changes only **future** postings; already-posted
`LINE_ITEMS` keep the `amount_gel` captured at posting time, which is enforced not here but in
`us_post_charges` (amounts are snapshotted at post). Prices are GEL, VAT-inclusive, stored in
**integer minor units (tetri)** (§M+1). All writes are operator-only (`reception_admin`/`admin`, §3)
and audited as money changes (§M+2). **Sensitivity = false:** no money is moved and no tab is
touched — this is reference-data management; the money-handling stories are the post/void/close ones.

## Proposed Approach

- **NestJS `billing` module** exposes the catalog endpoints (already declared in the billing service
  doc): `GET /v1/billing/catalog-items`, `POST /v1/billing/catalog-items`,
  `PATCH /v1/billing/catalog-items/:id`. A role guard admits only `reception_admin`/`admin` (§3, AC-4).
- **Create (AC-1):** validate `kind ∈ {cafe, retail}`, non-blank `name`, `price_gel > 0` (tetri);
  insert a `catalog_items` row with `active = true`; write `AUDIT_LOG catalog_item.created` (§M+2).
- **Edit (AC-2):** `PATCH` updates `name` and/or `price_gel`; write `AUDIT_LOG catalog_item.updated`
  with before/after (price is a money field). **Non-retroactive:** because `us_post_charges`
  snapshots `amount_gel` at posting time, editing the catalog price never alters posted line items —
  documented as the enforcing invariant (D-3, EDGE-3); this story does not touch `line_items`.
- **Deactivate / reactivate (AC-3/EDGE-2):** `PATCH … { active: false }` is the "remove" action — a
  **soft mark**, never a `DELETE`, even when referenced by `line_items` (D-2). The same `PATCH` with
  `{ active: true }` reactivates the same row, preserving its id and history. Each writes
  `AUDIT_LOG catalog_item.deactivated` / `catalog_item.reactivated`.
- **List (AC-4):** `GET` supports an `active` filter; `us_post_charges`'s picker queries
  `active = true` only. The management list can request all (active + inactive) for reactivation.
- **No hard delete endpoint** is exposed (D-2) — removal is always deactivation.
- **Drizzle** models `catalog_items` + the `catalog_kind` enum; SQL emitted to `supabase/migrations/`.
  RLS: operator-only writes; reads operator-scoped (mothers never read the catalog directly).

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
export const CatalogItemKind = z.enum(['cafe', 'retail']);

// POST /v1/billing/catalog-items
export const CreateCatalogItemRequest = z.object({
  kind: CatalogItemKind,
  name: z.string().trim().min(1),
  priceGel: z.number().int().positive(), // integer minor units (tetri); VAT-inclusive (§M+1)
});
export type CreateCatalogItemRequest = z.infer<typeof CreateCatalogItemRequest>;

// PATCH /v1/billing/catalog-items/:id  (any subset; at least one field)
export const UpdateCatalogItemRequest = z.object({
  name: z.string().trim().min(1).optional(),
  priceGel: z.number().int().positive().optional(),
  active: z.boolean().optional(),
}).refine((b) => Object.keys(b).length > 0, 'at least one field required');
export type UpdateCatalogItemRequest = z.infer<typeof UpdateCatalogItemRequest>;

export interface CatalogItemDto {
  id: string;                 // uuid
  kind: 'cafe' | 'retail';
  name: string;
  priceGel: number;           // tetri, VAT-inclusive
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

// GET /v1/billing/catalog-items?active=true  → CatalogItemDto[]
export const ListCatalogItemsQuery = z.object({
  active: z.coerce.boolean().optional(), // omit = all; true = active only (picker source)
});
```

### Invariants

- `kind ∈ {cafe, retail}`, `name` non-blank, `price_gel > 0` (integer minor units / tetri) — invalid
  data is rejected with no row written/updated (AC-1, EDGE-4).
- Removal is **deactivation** (`active = false`), never a hard delete — a referenced item keeps its
  row so `LINE_ITEMS.source_ref` stays valid (AC-3, EDGE-1, D-2).
- A deactivated item can be **reactivated** (same row, history preserved) (EDGE-2).
- Only `active = true` items are postable (enforced by `us_post_charges`'s picker query) (AC-4).
- Price edits are **non-retroactive** — posted `LINE_ITEMS` keep their snapshotted `amount_gel`
  (enforced in `us_post_charges`; not mutated here) (AC-2, EDGE-3, D-3).
- All writes are operator-only (`reception_admin`/`admin`) and audited as money-field changes (§3, §M+2).
- Prices are GEL, VAT-inclusive, no separate VAT line (§M+1).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.catalog_items` | add | café/retail SKU price list owned by billing (§9, service_mapping). |
| `public.audit_log` | append | `catalog_item.created` / `.updated` / `.deactivated` / `.reactivated`. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| catalog_items | id | uuid | no | gen_random_uuid() | PK; referenced by `line_items.source_ref` for café/retail rows |
| catalog_items | kind | catalog_kind (enum) | no | — | enum: cafe, retail |
| catalog_items | name | text | no | — | non-blank (CHECK length > 0) |
| catalog_items | price_gel | bigint | no | — | integer minor units (tetri); CHECK > 0; VAT-inclusive |
| catalog_items | active | boolean | no | true | soft-deactivate flag (D-2) |
| catalog_items | created_at | timestamptz | no | now() | |
| catalog_items | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| catalog_items | (active, kind) | btree | the picker query in `us_post_charges` (active items by kind) (AC-4) |

### Migration steps

1. `CREATE TYPE catalog_kind AS ENUM ('cafe','retail');` — reversible: `DROP TYPE`.
2. `CREATE TABLE public.catalog_items (...)` with `CHECK (price_gel > 0)` and `CHECK (length(btrim(name)) > 0)` — reversible: `DROP TABLE`.
3. `CREATE INDEX catalog_items_active_kind_idx ON public.catalog_items (active, kind);` — reversible: `DROP INDEX`.
4. Enable RLS on `public.catalog_items`: operator (`reception_admin`/`admin`) read+write; service role bypass; no mother access. — reversible: disable RLS / drop policies.

## Test Charter

### Happy path
- Create an item (`kind`, `name`, `price_gel>0`) ⇒ `catalog_items` row with `active=true`, `AUDIT_LOG catalog_item.created` written, item available to the post picker. (AC-1)
- Edit name and/or price ⇒ row updated, `AUDIT_LOG catalog_item.updated` (before/after) written. (AC-2)
- Deactivate an item ⇒ `active=false`, `AUDIT_LOG catalog_item.deactivated`, item drops from the active list/picker. (AC-3)
- Reactivate a deactivated item ⇒ `active=true`, same row/id, reappears in the picker, audited. (EDGE-2)

### Boundary / edge cases
- Deactivate an item **referenced** by historical `line_items` ⇒ soft-deactivated (not deleted); the `LINE_ITEMS → CATALOG_ITEMS` reference stays valid; no `DELETE` occurs. (AC-3, EDGE-1)
- Editing the price of an item with **already-posted** charges ⇒ posted `line_items.amount_gel` unchanged (verified via `us_post_charges` snapshot behavior); only future postings use the new price. (AC-2, EDGE-3, D-3)
- `GET ?active=true` returns only active items; `GET` (no filter) returns active + inactive. (AC-4)

### Failure modes
- Invalid data — `price_gel <= 0`, blank/whitespace `name`, or `kind` outside `{cafe, retail}` ⇒ rejected (Zod + DB CHECK), no row created/updated. (EDGE-4)
- Non-operator (`mother`/`nanuna`) create/edit/deactivate ⇒ `403`, no change. (AC-4)
- No hard-delete path exists (asserted): there is no `DELETE` endpoint. (D-2)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| identity (operator role) | real | role guard on all writes (AC-4) |
| line_items (reference for deactivate) | real (shared DB) | seed a referencing line item, then deactivate → row preserved (AC-3) |
| AUDIT_LOG | real | one audit event per create/update/deactivate/reactivate (§M+2) |
| us_post_charges picker | contract | `?active=true` is the picker's source of truth (AC-4) |

## Threat Model

**Sensitivity flag:** false

### Assets at risk
- Catalog reference data integrity (prices, kinds), and the `LINE_ITEMS → CATALOG_ITEMS` reference
  used by receipts/audit. No money is moved and no tab is touched here.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Non-operator edits prices | low | med | Operator-only role guard on all writes (§3, AC-4) |
| Hard delete orphaning historical charges | low | med | No delete endpoint; deactivation only (D-2) — referential integrity preserved |
| Retroactive price change altering posted tabs | low | med | Amounts snapshotted at post in `us_post_charges`; catalog edit doesn't touch `line_items` (D-3) |
| Invalid/negative price posted to tabs | low | low | Zod + DB CHECK `price_gel > 0` (EDGE-4) |

### Controls required
- Operator-only role guard on create/edit/deactivate.
- Soft-deactivate (no hard delete) to preserve references.
- DB CHECK constraints (`price_gel > 0`, non-blank name).
- `AUDIT_LOG` on every catalog mutation (money field, §M+2).

## Risks

### RISK-1 (low): Non-retroactive pricing is enforced in a sibling story
The "future postings only" guarantee depends on `us_post_charges` snapshotting `amount_gel` at post
time, not on this story. Blast radius: if a future change recomputed line-item amounts from the
catalog at read time, edits would silently re-price tabs. Mitigation: the invariant is documented in
both stories' tech designs and the post story's contract; a test in `us_post_charges` asserts the
snapshot.

## Non-Functional Requirements
- **NFR-1**: Catalog list/picker query p95 < 200ms (small, indexed table).
- **NFR-2**: No referential break — deactivation always preserves the row.

## Dependencies
- **DEP-1**: `AUDIT_LOG` (from `us_mother_signup`) and `public.users` role for the guard.
- **DEP-2**: `line_items` (from `us_post_charges`) for the deactivate-while-referenced test (test-time only).

## Decisions Log

### D-1: Café/retail catalog lives in billing
**Chosen: `CATALOG_ITEMS` owned by billing (spec D-1, service_mapping)**
Rationale (per locked product decision): café/retail are un-scheduled SKUs posted straight to the tab; only treatments need availability, so the treatment catalog stays in scheduling.
Considered and rejected: putting all catalogs in scheduling — couples un-scheduled SKUs to booking/availability machinery they don't need.

### D-2: Deactivate, never hard-delete, when referenced
**Chosen: soft `active=false`; no delete endpoint (spec D-2)**
Rationale (per locked product decision): historical `line_items` reference catalog items via `source_ref`; hard delete would orphan past charges and break receipts/audit (§M+2).
Considered and rejected: hard delete — breaks referential integrity for settled visits and audit history.

### D-3: Price edits are non-retroactive
**Chosen: posted line items keep their captured `amount_gel`; edits apply to future postings only (spec D-3)**
Rationale: a posted charge is a contract on the tab; re-pricing posted tabs would mis-state what the mother agreed to. Enforced by amount snapshotting in `us_post_charges`.
Considered and rejected: recompute amounts from the catalog at read time — lets later edits silently change posted tabs.

### D-4: Money stored as integer minor units (tetri)
**Chosen: `price_gel bigint` in tetri (architecture decision, §M+1)**
Rationale: integer minor units avoid float rounding error across the money path; consistent with `visits.total_gel` and `line_items.amount_gel`.
Considered and rejected: decimal/float GEL — float money is error-prone.

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (sub-categories/SKU codes) and Q-2 (bulk price updates) are
future-scope refinements captured in `ux.md`, non-blocking; this story uses flat name + price + kind.)
