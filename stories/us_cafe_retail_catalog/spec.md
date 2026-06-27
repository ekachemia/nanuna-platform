---
story_id: us_cafe_retail_catalog
title: Manage café & retail catalog
status: needs-design
phase: "§9 — Café & retail charges"
side: staff
service: billing
entities_touched: [CATALOG_ITEMS, LINE_ITEMS, AUDIT_LOG]
state_machines_touched: ["CATALOG_ITEMS.active (active → inactive)"]
complexity: small
created_at: 2026-06-26
epic: epic_visit_billing
derived_from: [C8]
---

# Manage café & retail catalog

## User Story
As a **`reception_admin`** (operator), I want to manage the café and retail catalog — the priced
items reception can post to a tab — so that café orders and retail sales are charged from a
consistent, maintained price list (§9, §M+1).

## Context & Business Value
Café and retail charges are **un-scheduled priced SKUs posted straight to the tab** (service_mapping
decision: `CATALOG_ITEMS` live in billing, not scheduling, because only treatments need
availability). §9 has `reception_admin` post café/retail charges priced from this catalog, and §M+1
prices café/retail per `CATALOG_ITEM` (GEL, VAT-inclusive). This story owns the catalog itself; the
posting of charges from it is `us_post_charges`. Keeping prior charges accurate means a referenced
item is **deactivated, never hard-deleted**, so historical `LINE_ITEMS` keep their meaning.

## Acceptance Criteria

### AC-1: Create a catalog item
**Given** `reception_admin` is managing the catalog
**When** they create an item with `kind ∈ {cafe, retail}`, a `name`, a `price_gel` (GEL, VAT-inclusive — §M+1), and `active = true`
**Then** a `CATALOG_ITEMS` row is created with those values;
**And** the item becomes available to post as a café/retail line item (`us_post_charges`);
**And** an `AUDIT_LOG` `catalog_item.created` event is written (money field — §M+2).

### AC-2: Edit a catalog item
**Given** an existing `CATALOG_ITEMS` row
**When** `reception_admin` edits its `name` or `price_gel`
**Then** the row is updated;
**And** an `AUDIT_LOG` `catalog_item.updated` event is written with before/after (price is a money field — §M+2);
**And** the new price applies only to **future** postings — already-posted `LINE_ITEMS` keep the price captured at posting time (their `amount_gel` is not retroactively changed).

### AC-3: Deactivate (not delete) an item that has been referenced by line items
**Given** a `CATALOG_ITEMS` row that is referenced by one or more `LINE_ITEMS` (via `source_ref`)
**When** `reception_admin` removes it from the active list
**Then** it is **deactivated** (`active = false`), **not** hard-deleted, so historical line items keep referring to a valid catalog row;
**And** a deactivated item no longer appears in the post-charge picker (`us_post_charges`);
**And** an `AUDIT_LOG` `catalog_item.deactivated` event is written.

### AC-4: Only an authorized operator manages the catalog; only active items are postable
**Given** the catalog-management actions
**When** they are invoked
**Then** the requester must be a `reception_admin` (§3) — mothers and nanunas cannot manage the catalog;
**And** only `active = true` items are offered for posting to a tab (consumed by `us_post_charges`).

## Edge Cases & Negative Scenarios

### EDGE-1: Deactivating an item referenced by historical line items
This is the core integrity case (AC-3): deactivation preserves the `LINE_ITEMS → CATALOG_ITEMS`
reference. A hard delete would orphan past charges and break receipts/audit trails (§M+2).

### EDGE-2: Reactivating a deactivated item
A deactivated item may be set `active = true` again (e.g. a seasonal café item returns); it reappears
in the picker. The same row is reused, preserving its history; an audit event records the change.

### EDGE-3: Editing the price of an item with open-visit charges already posted
Changing `price_gel` must not retroactively alter `amount_gel` on already-posted line items (AC-2).
Posted charges captured the price at posting time; only future postings use the new price.

### EDGE-4: Invalid item data
A non-positive `price_gel`, a blank `name`, or a `kind` outside `{cafe, retail}` is rejected; no
`CATALOG_ITEMS` row is created or updated.

## Out of Scope

- **OOS-1: Posting charges from the catalog to a tab** — owned by `us_post_charges` (§9).
- **OOS-2: The treatment / SERVICES catalog and provider/room resources** — owned by scheduling (§5); this catalog is café/retail SKUs only.
- **OOS-3: Inventory / stock levels for retail** — not modeled in v1; `CATALOG_ITEMS` is a price list, not a stock ledger.
- **OOS-4: VAT breakdown / tax configuration** — §M+1 prices are VAT-inclusive; no separate tax setup here.

## Flat Screens

| Screen | Purpose |
|---|---|
| Catalog list | Browse café & retail items with kind, name, price, active state |
| Catalog item create/edit | Add or edit an item (kind, name, price_gel, active) |
| Deactivate confirmation | Confirm deactivation (with note that referenced items are kept, not deleted) |

## Decisions log

### D-1: Café/retail catalog lives in billing
**Chosen: CATALOG_ITEMS owned by billing (service_mapping decision)**

Rationale (per locked product decision): café/retail are un-scheduled SKUs posted straight to the
tab; only treatments need availability, so the treatment catalog stays in scheduling and café/retail
with the tab in billing.

Considered and rejected:
- Put all catalogs (treatments + café/retail) in scheduling — couples un-scheduled SKUs to the
  booking/availability machinery they don't need.

### D-2: Deactivate, never hard-delete, when referenced
**Chosen: soft-deactivate (active = false); preserve the row when referenced by LINE_ITEMS**

Rationale (per locked product decision): historical line items reference catalog items via
`source_ref`; hard-deleting would orphan past charges and break receipts and the audit trail (§M+2).

Considered and rejected:
- Hard delete — breaks referential integrity for settled visits and audit history.

### D-3: Price edits are non-retroactive
**Chosen: already-posted line items keep their captured amount_gel; edits apply to future postings only**

Rationale: a posted charge is a contract on the tab; retroactively re-pricing settled or open tabs
would mis-state what the mother agreed to.

Considered and rejected:
- Repricing posted line items on catalog edit — corrupts finalized/in-progress tabs.

## Open Questions for Product

- **Q-1: Catalog categorization beyond kind.** Whether café/retail need sub-categories or SKU codes
  (vs flat name + price) is a UX/data-model refinement deferred to `/sdlc-ux` and `/sdlc-tech`.
- **Q-2: Bulk price updates.** Whether reception needs bulk price changes (e.g. seasonal menu) is a
  future enhancement, not in this story.
