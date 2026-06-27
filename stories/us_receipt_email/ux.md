---
story_id: us_receipt_email
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Settlement receipt email

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- EVENT-DRIVEN / NON-INTERACTIVE: no app screen. The UX surface is the rendered email itself
     (System / Transactional in ux/app_map.md). Stack: Resend + React Email.
     Receipt is itemized, VAT-inclusive, in GEL. -->

## Screen Inventory

There are **no navigable app screens** for this story. The surfaces below are one rendered
transactional **receipt email** (the mother-facing artifact) and an internal status row.

### Settlement receipt email (rendered)

**Entry point:** Not a route. Emitted by `notifications` when it consumes `payments.visit.settled`
(AC-1) — i.e., only on a *successfully settled* visit, never on `payment_pending` (EDGE-1).
Delivered via Resend; templated with React Email.

**Layout:**
- **Header band** — Nanuna logo (hosted PNG), centered.
- **Receipt heading** — "Receipt" + visit date and (optionally) visit reference.
- **Itemized table** — rows grouped/labelled by `type ∈ {service, childcare, café, retail}`, each line showing description + `amount_gel` in ₾. Voided items are absent (AC-3).
- **Total row** — emphasized **VAT-inclusive `total_gel`** in ₾, matching the amount charged to the wallet (AC-2); a small "prices are VAT-inclusive" note (VAT not line-itemed, §M+1).
- **Footer** — payment method echo (e.g., card ••••last4 if available), support contact, "this is a record of a completed payment", no unsubscribe (transactional).

**Components:**
- Logo image (with `alt`).
- Single-column ≤600px container.
- Itemized line-item table with type group labels; right-aligned currency column.
- Emphasized total row; VAT-inclusive footnote.

**Copy / Labels:** (Georgian primary + English fallback)
- Subject (ka): „თქვენი ქვითარი — Nanuna" · (en): "Your receipt — Nanuna"
- Heading: „ქვითარი" / "Receipt"
- Group labels: სერვისი/Service · ბავშვის მოვლა/Childcare · კაფე/Café · მაღაზია/Retail
- Total: „ჯამი (დღგ-ის ჩათვლით)" / "Total (VAT incl.)"
- Currency: amounts shown in **GEL (₾)** (§M+1 — all money is GEL in v1).
- VAT note: „ფასები მოიცავს დღგ-ს." / "Prices include VAT."

**Empty / error states:**
- Never rendered for `payment_pending` (EDGE-1) — only the `settled` event triggers it.
- A type group with no (non-voided) line items omits its section entirely; the receipt always shows at least the total it reflects.
- Send failure surfaces only on the internal indicator (AC-4); the visit stays `settled` regardless.

### Send-status indicator (internal)

**Entry point:** Not mother-facing. The `NOTIFICATIONS` row (`kind = settlement_receipt`,
`status ∈ {queued, sent, failed}`, `sent_at`) for support visibility (AC-4). No dedicated v1 admin
screen — shared internal indicator in app_map's System/Transactional section.

**Layout / Components / Copy:** status chip + recipient + `visit_id` + timestamp + bounce reason where available. Display only; delivery failure never reverses settlement.

---

## Flow Diagram

<!-- Cross-refs ux/app_map.md Journey J3 (Reception visit lifecycle) — this story is the terminal
     *Receipt email* node after Settlement (exactly-once). -->

```
J3 — Reception visit lifecycle (app_map, the spine §1)
  [Close visit] -> [Settlement (exactly-once §M+3.4)]
        │
   settled?  ──no (payment_pending)──> NO receipt  [EDGE-1]
        │ yes -> publish payments.visit.settled
        ▼
   notifications: consume (idempotent per visit_id AC-5)
   already sent for visit_id? ── yes ──> NO-OP  [AC-5 / EDGE-3]
        │ no
        ▼
   read settled VISIT + non-voided LINE_ITEMS (exclude voided)  [AC-3]
        ▼
   render Settlement receipt email (React Email):
     group lines by type {service, childcare, café, retail}, each amount_gel (₾)
     emphasize VAT-inclusive total_gel == wallet charge  [AC-2]
   insert NOTIFICATIONS(kind=settlement_receipt, status=queued)
        ▼
   submit to Resend
     ├─ accepted ──> status=sent, sent_at + AUDIT_LOG  [AC-4]
     └─ rejected/timeout/bounce ──> status=failed (+reason); retry; visit stays settled [AC-4/EDGE-2,5]

   (post-settlement refund issued ──> original receipt unchanged; refund notice OUT OF SCOPE [EDGE-4])
```

## Interaction Details

- No interactions inside the email (it is a record). All visit/payment actions live in the console (J3, J6), not here.
- Email-client constraints: inline CSS (React Email), table layout, ~600px max width, no external CSS/JS, system font stack, dark-mode-safe colors, bulletproof for Outlook. The itemized table must stack gracefully on narrow mobile (description over amount) without breaking column alignment of the total.
- Currency formatting: GEL with the ₾ symbol, two-decimal amounts, right-aligned column; the displayed total must be byte-for-byte the charged `total_gel` (no client-side recomputation — render the settled values, OOS-1).
- Accessibility: logo `alt`; the itemized table uses real table semantics (headers for description/amount) so screen readers announce each charge and the total; full **plain-text multipart fallback** reproducing the itemization and VAT-inclusive total in GEL.
- Localization: Georgian primary + English fallback inline; UTF-8 for Georgian glyphs and the ₾ symbol.

## Open Questions

- **Q-1 (carried from spec):** Email provider was undecided (§M+4); stack now selects **Resend + React Email** — from-address and bounce handling finalized in tech.
- **Q-2 (carried from spec):** Settled-event source/shape — `payments.visit.settled` vs. billing fan-out; and whether line items ride the event or are read back from billing. Tech to confirm the publisher and payload.
- **Q-3 (carried from spec):** Receipt formatting detail — whether childcare shows metered minutes, and whether VAT is shown as a separate line (§M+1 says VAT is not line-itemed) — deferred to tech/UX. Current design: VAT-inclusive total only, with a "prices include VAT" footnote.
- **Q-UX-1:** Bilingual presentation — single email with both languages vs. per-recipient locale. Confirm whether a locale preference exists.
- **Q-UX-2:** Is a PDF/printable receipt needed in v1? Spec OOS-4 says no — confirming the email body is the sole receipt artifact.

## Decisions Log

- **DL-1:** No app screen authored — System/Transactional surface. The deliverable is the rendered receipt email design, per `side: system`.
- **DL-2:** Single email shell (logo / single-column ≤600px / itemized table / emphasized total) on Resend + React Email, matching the other Nanuna transactional emails.
- **DL-3:** Line items grouped by `type` {service, childcare, café, retail}; voided items excluded; empty groups omitted (AC-2/AC-3).
- **DL-4:** VAT presented as inclusive total with a footnote rather than a separate line (§M+1: VAT not line-itemed) — flagged as Q-3 for confirmation.
- **DL-5:** Displayed total renders the settled `total_gel` verbatim (no recomputation in the email) — money is owned by billing/payments (OOS-1).
- **DL-6:** Bilingual (Georgian primary, English fallback) inline + plain-text multipart alternative for accessibility and deliverability; ₾/GEL formatting with UTF-8.
