---
story_id: us_cafe_retail_catalog
services: [billing]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§9 Café & retail charges", "§M Entities (CATALOG_ITEMS, LINE_ITEMS)", "§M+1 Money model", "§M+2 Audit"]
---

# Context Pack — us_cafe_retail_catalog

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: billing

### Relevant Entities
- **`CATALOG_ITEMS`** (`public.catalog_items`) (this story creates it) — café/retail SKU price list.
  - `id uuid PK` — referenced by `line_items.source_ref` for café/retail rows
  - `kind catalog_kind NOT NULL` — enum `cafe | retail`
  - `name text NOT NULL` — non-blank (CHECK)
  - `price_gel bigint NOT NULL` — **integer minor units (tetri)**, GEL, VAT-inclusive; CHECK > 0
  - `active boolean NOT NULL DEFAULT true` — soft-deactivate flag (never hard delete)
  - `created_at`, `updated_at timestamptz`
- **`LINE_ITEMS`** (`public.line_items`, read-only here) — references catalog items via `source_ref`;
  the reason deactivation must be soft (preserve the reference). Owned by `us_post_charges`.
- **`AUDIT_LOG`** — append `catalog_item.created` / `.updated` / `.deactivated` / `.reactivated`.

### Relevant Workflows (§9 — Café & retail charges)
- `reception_admin` maintains the café/retail price list; only `active=true` items are postable.
- Removal = deactivate (soft), preserving historical line-item references; reactivation reuses the row.
- Price edits apply to future postings only (posted line items keep their snapshotted amount).

### Invariants That Apply
- `kind ∈ {cafe, retail}`, `name` non-blank, `price_gel > 0` (tetri); invalid data rejected (AC-1, EDGE-4).
- Removal is deactivation (`active=false`), never hard delete; referenced rows preserved (AC-3, EDGE-1).
- Deactivated items can be reactivated (same row, history kept) (EDGE-2).
- Only `active=true` items are postable (enforced by `us_post_charges` picker) (AC-4).
- Price edits non-retroactive — posted `line_items.amount_gel` unchanged (enforced in `us_post_charges`) (AC-2, EDGE-3).
- Operator-only writes (`reception_admin`/`admin`); audited as money changes (§3, §M+2).
- Prices GEL, VAT-inclusive, no separate VAT line (§M+1).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| billing → identity | `public.users` | JWT role guard | operator-only writes (§3, AC-4). |
| billing (internal) | `line_items` ↔ `catalog_items` | `source_ref` FK-like reference | deactivation must preserve the row so historical charges stay valid (D-2). |
| billing → `us_post_charges` | `?active=true` list | contract | the post picker sources only active items from this catalog (AC-4). |
