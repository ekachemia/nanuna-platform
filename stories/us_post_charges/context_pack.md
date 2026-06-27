---
story_id: us_post_charges
services: [billing]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§1 The visit is the spine", "§3 Roles & multi-tenancy", "§9 Café & retail charges", "§M Entities (LINE_ITEMS, VISITS, CATALOG_ITEMS)", "§M+1 Money model", "§M+2 Audit", "§M+3.4 Exactly-once"]
---

# Context Pack — us_post_charges

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: billing

### Relevant Entities
- **`LINE_ITEMS`** (`public.line_items`) (this story creates it) — every charge on a visit; all four types.
  - `id uuid PK`, `visit_id uuid` → `public.visits(id)`
  - `type line_item_type NOT NULL` — enum `service | childcare | cafe | retail`
  - `source_ref uuid NULL` — `catalog_item_id` (café/retail) | `booking_id` (service) | `custody_id` (childcare)
  - `description text`, `quantity int NOT NULL DEFAULT 1`
  - `amount_gel bigint NOT NULL` — **integer minor units (tetri)**, VAT-inclusive, **snapshotted at post**
  - `voided_at timestamptz NULL`, `voided_by uuid NULL` — set by `us_void_line_item`
  - **Partial-unique index** `line_items_event_dedupe` on `(visit_id, source_ref) WHERE type IN ('service','childcare')` — event de-dupe / exactly-once (§M+3.4).
  - Partial index on `(visit_id) WHERE voided_at IS NULL` — the non-voided sum at close.
- **`VISITS`** (`public.visits`, read/lock) — `FOR UPDATE` + assert `status='open'` before attaching (`us_open_visit`).
- **`CATALOG_ITEMS`** (`public.catalog_items`, read) — café/retail price snapshot + `active` check (`us_cafe_retail_catalog`).
- **`AUDIT_LOG`** — append `line_item.posted` per charge.

### Relevant Workflows (§9 + Flows 2 & 3)
- Reception posts café/retail from the active catalog onto the open visit (optional quantity).
- Billing **consumes** `scheduling.booking.done` → `service` line item; `childcare.custody.released`
  → `childcare` line item (producers compute the amounts).
- All four types accrue to the one open visit (§1, the spine).

### Invariants That Apply
- Charges attach only to a `status='open'` visit; never to settled/payment_pending/absent (AC-4, EDGE-1/3).
- `amount_gel` snapshotted at post (tetri); later catalog edits never re-price posted rows (D-3).
- Event-driven charges de-duped on `(visit_id, source_ref)` (partial-unique, service/childcare):
  redelivery = no second row, no second audit (EDGE-2, §M+3.4).
- Café/retail posts are explicit operator actions, NOT de-duped (two coffees allowed) (EDGE-2).
- Reception posts require `reception_admin`/`admin`; only `active` catalog items postable (§3, AC-4, EDGE-4).
- Service/childcare amounts computed by producers, not billing (D-2).
- Café/retail post = one row with `quantity` + `amount_gel = price * quantity` (D-5).
- Every posted charge writes `AUDIT_LOG line_item.posted` (§M+2).
- Event with no open visit ⇒ surfaced/dead-lettered, not dropped, not attached to a closed visit (D-4, EDGE-1).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| billing ← scheduling | `scheduling.booking.done` `{visit_id, booking_id, amount_gel}` | in-process event | → `service` line item; de-dupe on `(visit_id, booking_id)` (AC-2, EDGE-2). |
| billing ← childcare | `childcare.custody.released` `{visit_id, custody_id, billed_gel}` | in-process event | → `childcare` line item; amount = `billed_gel` (computed by childcare §8); de-dupe on `(visit_id, custody_id)` (AC-3, EDGE-2). |
| billing → catalog_items | `active` + `price_gel` | shared DB read | café/retail price snapshot + active check (AC-1, EDGE-4). |
| billing → visits | `status='open'` (FOR UPDATE) | shared DB read/lock | the open-visit attach boundary (AC-4, EDGE-3). |
| billing → identity | `public.users` | JWT role guard | operator-only reception post (§3, AC-4). |
