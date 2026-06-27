---
story_id: us_void_line_item
services: [billing]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§9 Café & retail charges", "§10 Settlement (voids/refunds)", "§M Entities (LINE_ITEMS, VISITS)", "§M+1 Money model", "§M+2 Audit"]
---

# Context Pack — us_void_line_item

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: billing

### Relevant Entities
- **`LINE_ITEMS`** (`public.line_items`, modified) — this story adds `void_reason text` and sets the
  void fields:
  - `voided_at timestamptz NULL`, `voided_by uuid NULL` (already created in `us_post_charges`)
  - `void_reason text NULL` (added here; required when voided — CHECK `voided_at IS NULL OR void_reason IS NOT NULL`)
  - `amount_gel bigint` in **integer minor units (tetri)** — not changed by void; excluded from total.
- **`VISITS`** (`public.visits`, read/lock) — `FOR UPDATE` + assert `status='open'` for the
  pre-settlement gate (`us_open_visit`).
- **`AUDIT_LOG`** — append `line_item.voided` with before (live charge) / after (voided + reason + actor).

### Relevant Workflows (§9/§10 — corrections)
- `reception_admin` voids a mistaken/cancelled charge **while the visit is open** (pre-settlement),
  with a required reason; the row stays visible as voided.
- Voided items are excluded from `VISITS.total_gel` at close (`us_close_visit` sums only non-voided).
- After settlement, corrections are **refunds** (payments, `us_refund`) — not voids.

### Invariants That Apply
- Reason required (non-empty trimmed); blank rejected, no change, no audit (AC-2, EDGE-3).
- Void allowed only while parent visit `status='open'`; settled/payment_pending → refund path (AC-3, EDGE-1).
- Void is a soft mark (`voided_at`/`voided_by`/`void_reason`), never a delete; row kept (D-2).
- Voided items excluded from the close total (filter `voided_at IS NULL`) (AC-1).
- Idempotent: conditional `WHERE voided_at IS NULL` update; re-void / concurrent double-void = no-op,
  original metadata preserved, one audit event (AC-5, EDGE-4).
- Voiding a service/childcare line item does NOT un-render the booking or reopen custody — no
  cross-service write (EDGE-2).
- Operator-only (`reception_admin`/`admin`); `voided_by` from session (§3, AC-5).
- Every real void writes `AUDIT_LOG line_item.voided` before/after (§M+2, AC-4).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| billing → identity | `public.users` | JWT role guard | operator-only void; `voided_by` from session (§3, AC-5). |
| billing → visits | `status='open'` (FOR UPDATE) | shared DB read/lock | the pre-settlement gate; closes the race with `us_close_visit` (AC-3, EDGE-1). |
| billing → `us_close_visit` | non-voided sum | contract | the close sums only `voided_at IS NULL`; this story's exclusion guarantee relies on it (AC-1). |
| billing → payments (`us_refund`) | (none in this story) | — | post-settlement corrections are refunds, out of scope here (AC-3, OOS-1). |
| billing → (downstream) | `billing.line_item.voided` event | in-process event | emitted on real void only (not on no-op). |
