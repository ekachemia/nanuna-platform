---
story_id: us_receipt_email
services: [notifications]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§10 Settlement", "§M Entities & schema (NOTIFICATIONS, VISITS, LINE_ITEMS)", "§M+1 Money model", "§M+2 Audit requirements", "§M+4 External integrations (email-only / Resend)"]
---

# Context Pack — us_receipt_email

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: notifications

### Relevant Entities
- **`public.notifications`** (created by `us_email_verification`) — the §M sent-email ledger; this
  story writes `kind=settlement_receipt` rows. `dedupe_key` unique. **No new table in this story.**
- **`VISITS`** (billing, read-only) — `id`, `mother_id`, `status ∈ {open, closed, settled}`,
  `total_gel` (**integer TETRI**; `5000` == ₾50.00), `payment_method ∈ {desk, wallet}`. Reads the
  **settled** visit (`status='settled'`) in both MVP (desk) and Wave 2 (wallet).
- **`LINE_ITEMS`** (billing, read-only) — `visit_id`, `type ∈ {service, childcare, cafe, retail}`,
  `description`, `amount_gel` (**integer TETRI**, VAT-inclusive), `voided_at` (nullable). Read
  **non-voided only** (`voided_at IS NULL`).
- **`public.users`** (identity, read-only) — `email` by `id = visit.mother_id`; the
  **owner-authoritative** recipient (never an event-supplied `to_email`).
- **`public.audit_log`** — append `notification.settlement_receipt.sent` (recipient + entity; no
  card/token values).

### Relevant Workflows (§10 — Settlement)
- Receipt fires on **`billing.visit.settled`** `{ visit_id, mother_id, total_gel, payment_method,
  idempotency_key }` — emitted by `us_close_visit` on the `closed → settled` transition. In MVP this
  is the desk **mark-paid** (`payment_method='desk'`; the mother pays at the desk, the tab is still
  calculated in-app); in Wave 2 it is wallet auto-charge (`payment_method='wallet'`) — **same event**.
  Fires on **settled, not closed**: a `closed`-but-unpaid visit sends no receipt. The event carries
  `mother_id`, **not** `to_email`.
- **Recipient is owner-authoritative:** read `to_email` from `public.users` by the visit's
  `mother_id` — never from the event (F-2/F-3).
- Read the **settled** `VISITS` row + non-voided `LINE_ITEMS`; group by `type`; render itemized,
  VAT-inclusive receipt in GEL (₾), **formatting tetri → GEL (`₾ = tetri/100`, two decimals)** on
  every line and the total (F-1); send via Resend + React Email (idempotency key = `dedupe_key`);
  record `NOTIFICATIONS`.
- **Settlement never blocks on notifications** (§10, Flow 1) — a delivery failure never reverses
  the visit's `settled` state.

### Invariants That Apply
- Exactly one receipt per visit — unique `dedupe_key = 'settlement_receipt:<visit_id>'`; duplicate
  `billing.visit.settled` events no-op via `ON CONFLICT` (AC-5, EDGE-3).
- Receipt sent on the **`billing.visit.settled`** event (settlement, not close); a `closed`-but-unpaid
  visit sends none. Same trigger in MVP (desk) and Wave 2 (wallet) (EDGE-1).
- **Voided line items excluded** (`voided_at IS NOT NULL` filtered out) from rows and total (AC-3).
- Money is **integer TETRI**; the displayed amount is the authoritative `VISITS.total_gel`/
  `amount_gel` **value FORMATTED as `₾ = tetri/100`, two decimals** — value verbatim (never
  recomputed, OOS-1), only the format transforms (AC-2, BLOCKING FIX F-1).
- All money GEL (₾), VAT-inclusive, VAT **not** line-itemed (§M+1).
- **Recipient is owner-authoritative** — `to_email` read from `public.users` by the visit's
  `mother_id`, never event-supplied (F-2/F-3).
- `NOTIFICATIONS.status` forward-only `queued → sent | failed`; retry transitions, never re-inserts
  (EDGE-2).
- Delivery failure never mutates visit/payment state (AC-4, OOS-1).
- Read-back scoped by `visit_id`.

### Money / formatting notes (§M+1)
- **Money is integer TETRI** (minor units); format for display as `₾ = tetri / 100`, two decimals
  (e.g. `12345 → ₾123.45`). Single `formatGel` helper; applied to every line + the total. NEVER
  render the stored integer verbatim (BLOCKING FIX F-1).
- Amounts: `₾` symbol, two decimals, right-aligned; total emphasized.
- VAT-inclusive (Georgia standard rate, currently 18%), **not** shown as a separate line —
  "prices include VAT" footnote instead.
- No tips in v1.
- Card echo: at most `card_last4` (never PAN / processor token).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| billing → notifications | billing | in-process event **`billing.visit.settled`** | payload `{ visit_id, mother_id, total_gel (TETRI), payment_method, idempotency_key }`; fires on `closed → settled` (MVP desk mark-paid, Wave 2 wallet — same event). No `to_email` on the event (DEP-1, RISK-2) |
| notifications → billing (read) | billing | read `VISITS` + non-voided `LINE_ITEMS` (TETRI) | money authoritative in billing; render the value verbatim, FORMAT tetri→GEL (D-2, D-6, OOS-1) |
| notifications → identity (read) | identity | read `public.users.email` by `mother_id` | owner-authoritative recipient; never event-supplied (F-2/F-3) |
| notifications → Resend | email provider | Resend SDK `emails.send` + React Email | client reused from `us_booking_confirmation_email` (DEP-4) |
| notifications → audit | shared `audit_log` | append `notification.settlement_receipt.sent` | recipient + entity; no card/token values (§M+2) |
