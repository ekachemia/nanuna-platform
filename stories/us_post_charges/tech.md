---
story_id: us_post_charges
status: draft
author: tech-architect
created: 2026-06-26
services:
  - billing
sensitivity: true
verdict: ready
complexity: small
services_modified: [billing]
services_read: [scheduling, childcare, identity]
service_description_review_needed: yes
---

# Tech Design — Post charges to the tab

## Summary

This story is the single attach point where **all four** `LINE_ITEMS.type`s land on the one open
visit (§1, §9). It creates the **`LINE_ITEMS`** table and two write paths: **(1) reception-posted**
café/retail (`reception_admin` posts an `active` `CATALOG_ITEMS` row with an optional quantity), and
**(2) event-driven** charges billing **consumes** — `scheduling.booking.done` → a `service` line
item, and `childcare.custody.released` → a `childcare` line item (Flows 2 & 3). Two design rules
carry the weight: **amounts are snapshotted at posting time** into `amount_gel` (integer minor units
/ tetri) so a later catalog edit can never re-price a posted tab (D-3, the invariant `us_cafe_retail_catalog`
depends on); and **event-driven charges are de-duplicated on `source_ref`** so a redelivered event
never creates a second line item (EDGE-2, §M+3.4 exactly-once discipline) — enforced by a **partial-unique
index on `(visit_id, source_ref)` for event-driven types**. Reception café/retail posts are explicit
operator actions and may legitimately repeat (two coffees), so they are **not** de-duped. Every
charge attaches only to an `open` visit (AC-4, EDGE-3) and is audited (§M+2). Sensitivity = true: this
writes money onto the tab.

## Proposed Approach

- **NestJS `billing` module** exposes `POST /v1/billing/visits/:id/line-items` for the
  reception-posted café/retail path (already declared in the billing service doc). A role guard admits
  only `reception_admin`/`admin` (§3, AC-4).
- **Reception café/retail post (AC-1):** body carries `catalogItemId` + optional `quantity` (default
  1). In one transaction: (a) lock the visit `FOR UPDATE`, assert `status='open'` else reject
  `409 visit_not_open` (AC-4, EDGE-3); (b) load the `catalog_items` row, assert `active=true` else
  reject `409 item_unavailable` (AC-4, EDGE-4); (c) **snapshot** `amount_gel = price_gel * quantity`
  (tetri, D-3) and `type = kind` (cafe|retail), `source_ref = catalog_item_id`, a `description`
  (item name); (d) write the `line_items` row; (e) `AUDIT_LOG line_item.posted` (§M+2). **Quantity
  handling (D-5, resolves Q-1):** one `line_items` row carrying a `quantity` column and the
  per-row total `amount_gel` (not N rows) — simpler tab + void semantics.
- **Event-driven consume (AC-2/AC-3):** two in-process event handlers in billing:
  - `scheduling.booking.done` → `{ visit_id, booking_id, amount_gel }` → create `type='service'`,
    `source_ref = booking_id`, `amount_gel` from the event (the service price, computed by
    scheduling). Audit the system-posted charge.
  - `childcare.custody.released` → `{ visit_id, custody_id, billed_gel }` → create `type='childcare'`,
    `source_ref = custody_id`, `amount_gel = billed_gel` (computed once by childcare from authoritative
    timestamps — §8/§M+3.4). Audit the system-posted charge.
  Both handlers run inside the producer's metering/render transaction or are retried idempotently;
  either way the **de-dupe is the DB constraint**, not the handler.
- **De-dupe (the exactly-once core, EDGE-2):** a **partial-unique index** on
  `(visit_id, source_ref) WHERE type IN ('service','childcare')` rejects a duplicate event-driven
  insert; the handler does `INSERT … ON CONFLICT DO NOTHING` so a redelivery is a clean no-op (no
  second row, no second audit event). Café/retail rows are excluded from the index, so two coffees
  are both allowed (D-3/EDGE-2).
- **Open-visit requirement (AC-4, EDGE-1/EDGE-3):** every charge attaches only to a `status='open'`
  visit. An event arriving with **no** open visit (EDGE-1) is handled per **D-4**: log + raise a
  surfaced error (dead-letter / reception-visible), not silently dropped and not attached to a
  closed/absent visit. A reception post to a non-open visit returns `409 visit_not_open`.
- **Drizzle** models `line_items`, the `line_item_type` enum, the snapshot `amount_gel`/`quantity`,
  the event-driven de-dupe partial-unique index, and the non-voided partial index used by
  `us_close_visit`/`us_void_line_item`. SQL emitted to `supabase/migrations/`. RLS: mother reads her
  own visit's line items; operators read/write across mothers (§3).

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
export const LineItemType = z.enum(['service', 'childcare', 'cafe', 'retail']);

// POST /v1/billing/visits/:id/line-items  — reception posts a café/retail charge
export const PostChargeRequest = z.object({
  catalogItemId: z.string().uuid(),
  quantity: z.number().int().positive().default(1),
});
export type PostChargeRequest = z.infer<typeof PostChargeRequest>;

export interface LineItemDto {
  id: string;
  visitId: string;
  type: 'service' | 'childcare' | 'cafe' | 'retail';
  sourceRef: string;          // catalog_item_id | booking_id | custody_id
  description: string;
  quantity: number;
  amountGel: number;          // tetri, VAT-inclusive — SNAPSHOTTED at post (D-3)
  voidedAt: string | null;
  voidedBy: string | null;
  createdAt: string;
}

// Consumed events (billing is the consumer) — de-duped on (visitId, sourceRef)
export interface SchedulingBookingDoneEvent {
  type: 'scheduling.booking.done';
  visitId: string;
  bookingId: string;          // → source_ref
  amountGel: number;          // service price (tetri), computed by scheduling
}
export interface ChildcareCustodyReleasedEvent {
  type: 'childcare.custody.released';
  visitId: string;
  custodyId: string;          // → source_ref
  billedGel: number;          // metered charge (tetri), computed by childcare (§8)
}
```

### Invariants

- A charge attaches only to a `VISITS` row in `status='open'` — never to `settled`/`payment_pending`
  or an absent visit (AC-4, EDGE-1, EDGE-3).
- `amount_gel` is **snapshotted at posting time** (tetri); later catalog edits never alter a posted
  line item (D-3; the invariant `us_cafe_retail_catalog` relies on).
- Event-driven charges are **de-duped on `(visit_id, source_ref)`** (partial-unique, types
  service/childcare): a redelivered event creates no second row and no second audit (EDGE-2, §M+3.4).
- Reception café/retail posts are explicit operator actions and are **not** de-duped — repeats are
  allowed (two coffees) (EDGE-2).
- Reception posts require `reception_admin`/`admin`; only `active` catalog items are postable (§3,
  AC-4, EDGE-4).
- All four `type`s (`service`, `childcare`, `cafe`, `retail`) accrue to the same open visit (§1, D-1).
- Service/childcare amounts are computed by the **producers** (scheduling/childcare), not billing
  (D-2); billing only attaches them.
- Every posted charge writes `AUDIT_LOG line_item.posted` (§M+2).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.line_items` | add | every charge on a visit; all four types. |
| `public.visits` | read (lock) | `FOR UPDATE` + `status='open'` assertion at post. |
| `public.catalog_items` | read | café/retail price snapshot + `active` check (from `us_cafe_retail_catalog`). |
| `public.audit_log` | append | `line_item.posted`. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| line_items | id | uuid | no | gen_random_uuid() | PK |
| line_items | visit_id | uuid | no | — | FK → `public.visits(id)` |
| line_items | type | line_item_type (enum) | no | — | enum: service, childcare, cafe, retail |
| line_items | source_ref | uuid | yes | — | booking_id / custody_id / catalog_item_id |
| line_items | description | text | no | — | item/charge description |
| line_items | quantity | int | no | 1 | café/retail qty (D-5); 1 for event-driven |
| line_items | amount_gel | bigint | no | — | integer minor units (tetri); SNAPSHOTTED at post (D-3); VAT-inclusive |
| line_items | voided_at | timestamptz | yes | — | set by `us_void_line_item` |
| line_items | voided_by | uuid | yes | — | FK → `public.users(id)`; set by void |
| line_items | created_at | timestamptz | no | now() | |
| line_items | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| line_items | (visit_id, source_ref) WHERE type IN ('service','childcare') | **partial UNIQUE** | event-driven de-dupe / exactly-once (EDGE-2, §M+3.4) — named `line_items_event_dedupe` |
| line_items | (visit_id) WHERE voided_at IS NULL | partial btree | the non-voided sum at close (`us_close_visit` AC-1) and tab display |
| line_items | (visit_id) | btree | list all line items on a visit |

### Migration steps

1. `CREATE TYPE line_item_type AS ENUM ('service','childcare','cafe','retail');` — reversible: `DROP TYPE`.
2. `CREATE TABLE public.line_items (...)` with FK to `public.visits` — reversible: `DROP TABLE`.
3. `CREATE UNIQUE INDEX line_items_event_dedupe ON public.line_items (visit_id, source_ref) WHERE type IN ('service','childcare');` — reversible: `DROP INDEX`. **The exactly-once de-dupe.**
4. `CREATE INDEX line_items_non_voided_idx ON public.line_items (visit_id) WHERE voided_at IS NULL;` — reversible: `DROP INDEX`.
5. `CREATE INDEX line_items_visit_idx ON public.line_items (visit_id);` — reversible: `DROP INDEX`.
6. Enable RLS on `public.line_items`: mother reads line items of her own visits (`visit_id` → visit `mother_id = auth.uid()`); operator read+write; service role bypass. — reversible: disable RLS / drop policies.

## Test Charter

### Happy path
- Reception posts an active café item (qty 1) to an open visit ⇒ `line_items` row `type=cafe`, `source_ref=catalog_item_id`, `amount_gel=price_gel` (snapshotted, tetri), `AUDIT_LOG line_item.posted`, appears on the tab. (AC-1)
- Reception posts a retail item with qty 3 ⇒ one row, `quantity=3`, `amount_gel=price_gel*3` (D-5). (AC-1)
- `scheduling.booking.done` for an open visit ⇒ `line_items` row `type=service`, `source_ref=booking_id`, `amount_gel` from the event, audited. (AC-2)
- `childcare.custody.released` for an open visit ⇒ `line_items` row `type=childcare`, `source_ref=custody_id`, `amount_gel=billed_gel`, audited. (AC-3)

### Boundary / edge cases
- **Duplicate event delivery** (`booking.done` or `custody.released` delivered twice for the same `source_ref`) ⇒ **exactly one** line item; the second is an `ON CONFLICT DO NOTHING` no-op; no second audit event. (EDGE-2, §M+3.4)
- Reception posts the **same** café item twice (two coffees) ⇒ **two** line items (not de-duped — explicit operator action). (EDGE-2)
- Posting after a catalog **price edit** ⇒ the new post uses the new price; previously-posted rows keep their snapshotted `amount_gel` (cross-ref `us_cafe_retail_catalog` D-3). (AC-1, D-3)

### Failure modes
- Post / event to a visit **not** `open` (settled/payment_pending) ⇒ reception post `409 visit_not_open`; event-driven charge not attached (EDGE-3, AC-4). Post-close corrections are refunds, not charges.
- Event arriving with **no open visit** for the mother ⇒ handled per D-4: surfaced/dead-lettered, not silently dropped, not attached to a closed/absent visit. (EDGE-1)
- Posting a **deactivated** (`active=false`) catalog item ⇒ `409 item_unavailable`, no row. (EDGE-4, AC-4)
- Non-operator (`mother`/`nanuna`) reception post ⇒ `403`, no row. (AC-4)
- **Concurrent duplicate event** (two parallel deliveries of the same `booking.done`) ⇒ the partial-unique index admits exactly one row; the loser's insert no-ops. — **concurrency test with real parallel transactions** (EDGE-2, §M+3.4). See `writing-concurrency-tests`.

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| scheduling (`booking.done`) | stub/emit event | assert a single `service` line item; amount from event (AC-2) |
| childcare (`custody.released`) | stub/emit event | assert a single `childcare` line item; amount = billed_gel (AC-3) |
| catalog_items (`us_cafe_retail_catalog`) | real (shared DB) | active check + price snapshot (AC-1, EDGE-4) |
| visits (`us_open_visit`) | real | open-visit lock + status assertion (AC-4, EDGE-3) |
| AUDIT_LOG | real | one `line_item.posted` per posted/consumed charge; none on de-dupe no-op |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Money on the tab (line item amounts); exactly-once integrity of event-driven charges; operator
  authorization; the open-visit boundary; audit integrity.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Duplicate event double-charging the mother | med | high | Partial-unique `(visit_id, source_ref)` de-dupe + `ON CONFLICT DO NOTHING` (EDGE-2, §M+3.4) |
| Charge landing on a closed/settled tab (overcharge after close) | med | high | `FOR UPDATE` + `status='open'` assertion; reject otherwise (AC-4, EDGE-3) |
| Catalog edit silently re-pricing a posted tab | low | med | `amount_gel` snapshotted at post; never recomputed (D-3) |
| Non-operator posting charges (IDOR / privilege) | low | high | Operator-only guard; mothers/nanunas rejected (§3, AC-4); see `scoping-tenant-queries` |
| Posting a deactivated SKU | low | low | `active=true` assertion at post (EDGE-4) |
| Mother reading another mother's tab line items | low | med | RLS via visit `mother_id = auth.uid()` |
| Tampered event amount (forged price) | low | high | Producers compute amounts; event source authenticated in-process (monolith); Wave 2 external bus must sign/validate |

### Controls required
- Partial-unique de-dupe index for event-driven charges + idempotent insert.
- Open-visit lock + status assertion.
- Amount snapshotting at post.
- Operator-only guard; RLS on `line_items`.
- `AUDIT_LOG line_item.posted` per charge (§M+2).

## Risks

### RISK-1 (med): EDGE-1 — event with no open visit
There is no open container to attach to. Blast radius: a rendered service or metered childcare charge
could be lost. Mitigation (D-4): surface/dead-letter rather than drop; §6 requires a visit be opened
first, so this is an operational anomaly to flag, not a normal path. Wave 2 may add a hold/retry.

### RISK-2 (low): De-dupe scope vs café/retail repeats
The de-dupe index intentionally excludes café/retail so repeats are allowed; if a café row ever
needed idempotency (it doesn't in v1), this would need a per-post idempotency key. Mitigation:
documented; reception posts are explicit, non-idempotent actions by design (EDGE-2).

## Non-Functional Requirements
- **NFR-1**: Post endpoint p95 < 400ms (lock + insert + audit).
- **NFR-2**: Exactly-once for event-driven charges under duplicate/concurrent delivery.

## Dependencies
- **DEP-1**: `visits` (`us_open_visit`) and `catalog_items` (`us_cafe_retail_catalog`) tables exist.
- **DEP-2**: Event-bus seam delivering `scheduling.booking.done` and `childcare.custody.released`
  with `visit_id` + amount (producers own the amounts).
- **DEP-3**: `AUDIT_LOG` + `public.users` role for the guard.

## Decisions Log

### D-1: All four line-item types accrue to the one open visit
**Chosen: reception posts cafe/retail; service & childcare arrive via events into the same VISIT (spec D-1, §1, Flows 2 & 3)**
Rationale (per locked product decision): §1 makes the visit the spine every charge accrues to; producers feed line items via events. This story is the single attach point.
Considered and rejected: each producing service owns its own charges — fragments the tab and breaks single-spine settlement.

### D-2: Billing consumes booking.done and custody.released; producers compute amounts
**Chosen: billing consumes `scheduling.booking.done` → service line item and `childcare.custody.released` → childcare line item; amounts come from the producers (spec D-2)**
Rationale (per locked product decision): scheduling/childcare own pricing/metering; billing only attaches.
Considered and rejected: reception manually posts service/childcare too — duplicates producer work and risks divergence.

### D-3: Snapshot amount_gel at posting time; de-dupe event-driven charges on source_ref
**Chosen: capture `amount_gel` when posted; de-dupe event-driven types on `(visit_id, source_ref)` via partial-unique (spec D-3)**
Rationale: protects the tab from later catalog edits and from duplicate event delivery (§M+3.4 exactly-once).
Considered and rejected: recompute amounts from catalog/source at read time — lets later edits silently change a posted tab.

### D-4: Event with no open visit is surfaced/dead-lettered, not dropped (resolves spec Q-2/EDGE-1)
**Chosen: log + surface (dead-letter / reception-visible); never attach to a closed/absent visit**
Rationale: §6 requires a visit be opened first; a charge with nowhere to land is an operational anomaly that must not be silently lost.
Considered and rejected: silently drop the charge (loses revenue/record); auto-open a visit (violates the explicit-open rule, §6).

### D-5: Café/retail posts carry a quantity on one row (resolves spec Q-1)
**Chosen: one `line_items` row with `quantity` + per-row `amount_gel = price * quantity`**
Rationale: simpler tab, void, and total semantics than N rows; the operator sees one line "Coffee ×3".
Considered and rejected: one row per unit — clutters the tab and complicates a single void.

## Challenges back to BA
(none — verdict: ready. Spec Q-1 resolved as D-5 (quantity on one row); spec Q-2 (no-open-visit
handling) resolved as D-4 (surface/dead-letter).)
