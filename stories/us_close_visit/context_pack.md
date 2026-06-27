---
story_id: us_close_visit
services: [billing]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§1 The visit is the spine", "§3 Roles & multi-tenancy", "§10 Settlement", "§M Entities (VISITS, LINE_ITEMS, CUSTODY_RECORDS)", "§M+1 Money model", "§M+2 Audit", "§M+3.4 Exactly-once settlement"]
---

# Context Pack — us_close_visit

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: billing

### Relevant Entities
- **`VISITS`** (`public.visits`) — **structural change:** adds `payment_method` (`'desk'|'wallet'`,
  null until settled), `settled_at timestamptz null`, `settled_by uuid null` → users; enum extended to
  `open | closed | settled` (`payment_pending` reserved for Wave 2). At **close**: `status open → closed`,
  `total_gel` finalized, `closed_at`/`closed_by` set. At **mark-paid**: `status closed → settled`,
  `payment_method='desk'`, `settled_by` (= whoever marked it — mother or operator) / `settled_at` set.
  Base columns from `us_open_visit`.
- **`LINE_ITEMS`** (`public.line_items`, read) — summed at close: `SUM(amount_gel) WHERE visit_id=:id
  AND voided_at IS NULL`. Created/owned in `us_post_charges`. Amounts in tetri.
- **`CUSTODY_RECORDS`** (`public.custody_records`, **cross-service read**, owned by childcare) — the
  §10 safety gate: any `status='in_care'` on the visit blocks close. Relies on a `(visit_id, status)`
  index.
- **`AUDIT_LOG`** — append `visit.closed` (close) + `visit.settled` (mark-paid), each before/after.
  Recorded on real transitions only, not on block/no-op.

### Relevant Workflows (§10 — Settlement, lifecycle `open → closed → settled`)
- `reception_admin` **closes** the mother's open visit when she leaves → billing finalizes the
  VAT-inclusive total (`open → closed`) → emits `billing.visit.closed`. Billing never moves money.
- **Close is blocked while any child is still in care** — every custody record must be released first
  (§10 safety gate). Hard block, no override.
- **MVP desk payment (mark-paid):** there is **no in-app charge**. The tab is calculated in-app; the
  mother pays at the desk. Mark-paid may be performed by **the mother for her own visit
  (`visit.mother_id = auth.uid()`) OR a `reception_admin`/`admin` for any visit** → `closed → settled`,
  `payment_method='desk'`, `settled_by` = whoever marked it, `settled_at` → emits
  **`billing.visit.settled`** `{ visit_id, mother_id, total_gel, payment_method, idempotency_key }`
  (the receipt fires on this). A mother on **another** mother's visit ⇒ `403`.
- **Wave 2** (`us_settle_visit`) replaces the desk mark-paid with wallet auto-charge
  (`payment_method='wallet'`) but performs the **same** `closed → settled` transition and emits the
  **same** `billing.visit.settled`.

### Invariants That Apply
- Lifecycle `open → closed → settled`; no path skips `closed`.
- `total_gel` at close = sum of `voided_at IS NULL` line items; voided excluded; `0` when none.
  Integer minor units (tetri), GEL, VAT-inclusive, no tips, no separate VAT line (§M+1).
- Close blocked while any `CUSTODY_RECORD.status='in_care'`; reject naming children; visit stays
  `open`; no total, no event, no audit (§10, AC-3, EDGE-1). No "close anyway".
- Mark-paid requires `status='closed'`: an `open` visit is rejected `409 visit_not_closed` (cannot
  settle an unclosed visit, EDGE-7) — the §10 in-care gate is enforced indirectly (settle needs
  `closed`, close already blocked on in-care).
- Close is idempotent: only an `open` visit transitions; re-close is a no-op (AC-5, EDGE-5).
- Mark-paid is idempotent: re-marking a `settled` visit is a no-op — no second `billing.visit.settled`,
  no duplicate audit (AC-5, EDGE-6).
- Concurrent closes / mark-paids transition + emit exactly once (conditional `WHERE status='open'` /
  `WHERE status='closed'` updates + visit-derived keys `visit:<id>:close` / `visit:<id>:settle`)
  (§M+3.4, EDGE-2).
- Billing finalizes (close) + records desk payment (mark-paid); never charges the wallet in MVP.
- **Close is operator-only** (`reception_admin`/`admin`); `closed_by` from session (§3).
- **Mark-paid:** mother on her own visit OR operator on any visit; mother on another mother's visit ⇒ `403` (RLS own-row + ownership re-check). `settled_by` = whoever marked it (mother or operator).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| billing → childcare | `custody_records` | shared DB read (in close txn) | the §10 in-care safety gate; read `(visit_id, status)`; reject if any `in_care` (AC-3). |
| billing → profiles | `children.name` | shared DB read | name the blocked children in the reject message. |
| billing → identity | `public.users` | JWT role + FK | close: operator-only guard (`closed_by` from session); mark-paid: mother-owns-visit OR operator, ownership re-check + RLS (`settled_by` from session) (§3). |
| billing → payments | `billing.visit.closed` event | in-process event | carries `total_gel` + key `visit:<id>:close`; consumed by payments in **Wave 2** (no consumer in MVP). |
| billing → notifications | `billing.visit.settled` event | in-process event | settlement receipt email (`us_receipt_email`) fires on **settled**, not closed; payload `{ visit_id, mother_id, total_gel, payment_method, idempotency_key }`. Same event in MVP (desk) and Wave 2 (wallet). |
