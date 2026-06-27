---
service: billing
title: Billing
owned_phases:
  - "§6 — Arrival & visit open"
  - "§9 — Café & retail charges"
  - "§10 — Settlement (tab finalization)"
status: active
---

# Billing

## Summary
Owns the **VISIT spine** (§1) — the single open container per mother per arrival that every charge
accrues to as a `LINE_ITEM`, regardless of which service produced it (service, childcare, café,
retail). Billing **computes what is owed**: it enforces at-most-one-open-visit per mother (§M+3.2),
receives charges (reception-posted café/retail plus service/childcare via events), supports
pre-settlement **voids**, and at close finalizes the VAT-inclusive GEL total (§M+1) and hands it to
payments for collection. **Foundational on the data axis (the spine)** but at request time it mostly
*consumes events*. It does **not** move money (→ payments) and does not own bookings (→ scheduling)
or custody (→ childcare).

## Entities owned (this service is source-of-truth)

- `VISITS`
- `LINE_ITEMS`
- `CATALOG_ITEMS`

## Entities read from other services

- `USERS` (identity) — to resolve the `mother_id` tenancy spine and authorize the `reception_admin` operator role (§3)

## Workflows supported

<!-- auto-managed: append-only -->
- Open the single visit on arrival; at most one open VISIT per mother, enforced under concurrency by a partial-unique constraint (§M+3.2) (us_open_visit)
- Close the visit; sum non-voided LINE_ITEMS into a VAT-inclusive total and trigger settlement; blocked while any child is still in care (§10) (us_close_visit)
- Manage the café & retail catalog (CRUD on CATALOG_ITEMS; deactivate-not-delete when referenced) (us_cafe_retail_catalog)
- Post charges to the open visit: reception-posted café/retail plus service/childcare received via events (§1, §9) (us_post_charges)
- Void/correct a line item before settlement with a required reason; excluded from the total; fully audited before/after (§M+2) (us_void_line_item)

### Designed contract detail (tech-architect 2026-06-26)

- **Single-open enforcement** is a **partial-unique index** `visits_one_open_per_mother` on `visits (mother_id) WHERE status='open'`; open uses `INSERT … ON CONFLICT DO NOTHING` + read-back so re-open is an idempotent no-op (no second row, no `visit.opened` audit/event) (§M+3.2) (us_open_visit)
- **Money is stored in integer minor units (tetri)** across `visits.total_gel`, `line_items.amount_gel`, `catalog_items.price_gel` — GEL, VAT-inclusive, no tips, no separate VAT line (§M+1) (us_open_visit, us_cafe_retail_catalog, us_post_charges)
- **Close** sums `line_items WHERE voided_at IS NULL` into `visits.total_gel`, moves `open → payment_pending` (MVP: awaiting desk payment; Wave 2: payments auto-charges via the `billing.visit.closed` event), and is **hard-blocked while any `custody_records.status='in_care'` on the visit** (§10 safety gate; cross-service read of childcare) (us_close_visit)
- **Close is idempotent** (conditional `UPDATE … WHERE status='open'`) and carries a **visit-derived idempotency key** `visit:<id>:settle` for exactly-once settlement (§M+3.4) (us_close_visit)
- **Event-driven charges de-dupe** on a **partial-unique index** `line_items_event_dedupe` on `(visit_id, source_ref) WHERE type IN ('service','childcare')`; café/retail posts are explicit operator actions and are **not** de-duped (two coffees allowed) (§M+3.4) (us_post_charges)
- **Line-item amounts are snapshotted at posting time**; a later `catalog_items` price edit never re-prices a posted tab; café/retail posts carry a `quantity` on one row (us_post_charges, us_cafe_retail_catalog)
- **Catalog removal = deactivate (`active=false`), never hard-delete** when referenced by `line_items`; only `active` items are postable; price edits are non-retroactive (us_cafe_retail_catalog)
- **Void is pre-settlement only** (parent visit must be `status='open'`), requires a non-empty `void_reason`, is a soft mark (never delete), idempotent (conditional `WHERE voided_at IS NULL`), and excluded from the close total; post-settlement corrections are refunds (payments, `us_refund`) (§9/§10/§M+2) (us_void_line_item)
- **All billing writes are operator-only** (`reception_admin`/`admin`, §3) with `opened_by`/`closed_by`/`voided_by` taken from the session; mothers read their own visit/tab via RLS (`mother_id = auth.uid()`); visit open/close, every posted charge, and every void write `AUDIT_LOG` before/after (§M+2)

## Related epics

<!-- auto-managed: append-only -->
- epic_visit_billing
- us_open_visit
- us_close_visit
- us_cafe_retail_catalog
- us_post_charges
- us_void_line_item

## Public API surface

```
POST   /v1/billing/visits                       # open a visit for a mother (idempotent; reuses existing open visit)
POST   /v1/billing/visits/:id/close             # finalize VAT-inclusive total + trigger settlement (blocked if any child in care)
POST   /v1/billing/visits/:id/line-items        # reception posts a cafe/retail charge from the catalog
POST   /v1/billing/line-items/:id/void          # void a line item pre-settlement (reason required)
GET    /v1/billing/catalog-items                # list catalog items (active only when posting)
POST   /v1/billing/catalog-items                # create a cafe/retail catalog item
PATCH  /v1/billing/catalog-items/:id            # edit name/price or (de)activate (deactivate-not-delete when referenced)
```

Brief notes: at-most-one `open` VISIT per `mother_id` enforced by a **partial-unique constraint**,
not app logic (§M+3.2); money is **GEL, VAT-inclusive, no tips** (§M+1); the close total sums only
`LINE_ITEMS` with `voided_at IS NULL`; settlement carries an idempotency key derived from the visit
(§M+3.4) but the charge itself is owned by payments; visit open/close, every posted charge, and
every void write `AUDIT_LOG` entries with before/after (§M+2). Operator-only writes
(`reception_admin`, §3).

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `billing.visit.opened` | A new open VISIT is created on arrival | `visit_id`, `mother_id`, `opened_by` |
| `billing.visit.closed` | Visit closed + total finalized; settlement triggered | `visit_id`, `mother_id`, `total_gel`, `idempotency_key` |
| `billing.line_item.voided` | A line item is voided pre-settlement | `visit_id`, `line_item_id`, `voided_by`, `reason` |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| `scheduling.booking.done` | scheduling (Flow 3) | Create a `service` LINE_ITEM on the mother's open VISIT (`source_ref = booking_id`); de-dupe on source_ref |
| `childcare.custody.released` | childcare (Flow 2, §8) | Create a `childcare` LINE_ITEM on the open VISIT (`source_ref = custody_id`, `amount_gel` = computed `billed_gel`); de-dupe on source_ref |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: billing
