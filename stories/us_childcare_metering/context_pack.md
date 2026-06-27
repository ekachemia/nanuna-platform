---
story_id: us_childcare_metering
services: [childcare, billing]
services_read: [profiles, billing, identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§8 Metered childcare", "§10 Settlement (close block)", "§M Entities", "§M+1 Money model", "§M+2 Audit", "§M+3.4 Exactly-once / compute-once"]
---

# Context Pack — us_childcare_metering

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.
Headless story — no operator UI of its own (UX DL-1). **Money path** (sensitivity false, but correctness-critical).

## Service: childcare (producer) → billing (LINE_ITEMS owner)

### Relevant Entities
- **`custody_records`** (existing) — read authoritative `check_in_at`/`check_out_at`; guarded UPDATE of `metered_minutes` (int) + `billed_gel` (numeric(10,2), GEL).
- **`line_items`** (billing-owned) — this story writes one `type='childcare'` row per released record: `{visit_id, type:'childcare', source_ref: custody_id, description, amount_gel}`.
- **`audit_log`** (shared, §M+2) — money event on the charge; `childcare.metering_skipped` on bad timestamps.

### The metering rules (§8 / §M+1)
- `elapsed = ceil((check_out_at - check_in_at) / 1 min)`; `metered_minutes = max(30, ceil(elapsed/30)*30)` — **round up to 30, minimum 30**. Boundary (e.g. 60m) bills its own bucket, not the next (EDGE-3).
- `billed_gel = (metered_minutes/60) * rate`, VAT-inclusive, 2-dp GEL. Rate is **configurable** (env `CHILDCARE_RATE_TETRI`) with a **default of 2000 tetri = ₾20/child-hour** (§M+1, D-5b) — read at runtime, default applied when unset, never hardcoded into the compute. E.g. 45 min → rounds to 1h → ₾20 (2000 tetri) at the default rate.
- **Per child:** one event → one metered value → one line item. Two children for one hour = two child-hours / two rows (AC-4).

### Exactly-once (§M+3.4) — the core correctness guarantee
- Compute keyed on the custody id: `UPDATE custody_records SET metered_minutes=$, billed_gel=$ WHERE id=$ AND metered_minutes IS NULL`. `rowCount=0` ⇒ already metered, stop.
- Line item idempotent via **partial UNIQUE index `line_items(source_ref) WHERE type='childcare'`** — a retried event cannot create a second row (EDGE-1).
- The metered-minutes UPDATE and the line-item insert are **one transaction** (atomic compute-once).

### Trigger + close-block
- Triggered by the in-process `childcare.custody.released` event from `us_child_release` (no HTTP endpoint).
- **Close-block (AC-5, §10):** a child still `in_care` on a visit blocks that visit's close. Enforced by billing's `us_close_visit` via `NOT EXISTS(custody_records WHERE visit_id=$ AND status='in_care')`. This story guarantees the childcare-side state; it does not implement close (OOS-4).
- EDGE-4: missing/`check_out_at < check_in_at` ⇒ **no charge**, audit `metering_skipped`; never a zero/negative line item.

### Invariants That Apply
- Metered minutes computed exactly once from authoritative timestamps; never from client input (§M+3.4).
- Round up to 30, min 30, per child (§8); boundary bills own bucket (EDGE-3).
- Exactly one childcare line item per custody record (partial unique index, §M+3.4).
- Compute + line-item insert atomic (one transaction).
- Bad timestamps ⇒ no charge, audited (EDGE-4).
- Child in care blocks visit close (AC-5, §10).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| childcare → us_child_release | `childcare.custody.released` | in-process event (consumed) | the trigger; carries authoritative timestamps |
| childcare → billing | `line_items` | cross-service write | childcare row owned by billing; idempotent via partial unique index (Flow 2, RISK-1) |
| childcare → profiles | `children` | read | child name for the line-item description |
| childcare → billing | close-block state | read by billing | `us_close_visit` reads `in_care` on the visit (AC-5, §10) — not called here |
