---
story_id: us_payment_reconciliation
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Payment reconciliation view

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

Reconciliation is the **Reception/Admin console Payments** landing surface within **J6 — Refund
(post-settlement)** (Reconciliation / Settled payment detail → … ). It lives at `/console/payments`
(`auth, role:reception_admin`) and is the entry point from which us_refund's payment-detail drill-in
hangs. It is **strictly read-only**: it lists `PAYMENTS` + `REFUNDS`, filters them, and computes
daily totals — it never moves money or mutates state. Money is **GEL**; copy is **Georgian +
English**; **WCAG AA**.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. -->

### Reconciliation list

**Entry point:** `/console/payments` from the console nav (Payments). The default reconciliation
landing for `reception_admin` / `admin` (AC-5).

**Layout:** A header with the date/status filters and the daily-totals summary, above a read-only
table of `PAYMENTS` and `REFUNDS` rows for the selected day.

**Components:**

- **Read-only table.** Payment rows: visit reference, `amount_gel` (GEL), `status ∈ {pending,
  succeeded, failed}`, `attempt_count`, timestamp. Refund rows: linked payment, `amount_gel`,
  `status`, `reason`, `created_by`, timestamp (AC-1). Rows are visually distinguishable
  (payment vs. refund).
- Each settled payment row links into us_refund's **Settled payment detail** (the only navigation
  off this screen) — that drill-in is read until the operator chooses to refund, keeping this view
  itself read-only.
- No create/charge/reverse controls anywhere (AC-4) — there is deliberately no action column that
  mutates anything.
- Failed/pending rows are shown for audit transparency (EDGE-2, EDGE-3) and visually marked.

**Copy / Labels:**

- Title: "Payments & refunds" / "გადახდები და დაბრუნებები".
- Column headers (bilingual): Visit / ვიზიტი; Amount (₾) / თანხა (₾); Status / სტატუსი; Attempts /
  მცდელობები; Reason / მიზეზი; By / ვინ; Time / დრო.
- Status chips: Succeeded / გადახდილი; Pending / მოლოდინში; Failed / ვერ მოხერხდა.

**Empty / error states:**

- No rows for the selected day → the **Empty state** (below), not an error (EDGE-1).

### Filters (date / status)

**Entry point:** Filter controls in the Reconciliation list header (AC-2).

**Layout:** A compact filter bar: a date (or date-range) picker and a status selector; applying them
re-queries the list and recomputes totals.

**Components:**

- **Date filter** (single day default; range supported per AC-3 "date or date range").
- **Status filter**: succeeded / failed / pending (AC-2).
- Applying filters updates both the table and the daily-totals summary; clearing returns to the
  default day.

**Copy / Labels:**

- Date: "Date" / "თარიღი".
- Status: "Status" / "სტატუსი" with options Succeeded / Failed / Pending (bilingual).
- "Clear filters" / "ფილტრების გასუფთავება".

**Empty / error states:**

- A filter combination yielding no rows → Empty state with zeroed totals (EDGE-1); the filter values
  remain so the operator can adjust them.

### Daily totals summary

**Entry point:** Rendered in the Reconciliation list header for the selected date/range (AC-3).

**Layout:** A small totals strip / card group: total charged, total refunded, net takings — with
**pending shown separately** (not folded into net).

**Components:**

- **Total charged** = sum of `succeeded` payments in GEL (AC-3).
- **Total refunded** = sum of `succeeded` refunds in GEL (AC-3); refunds counted on the day they
  occurred (EDGE-4).
- **Net takings** = charged − refunded, GEL (AC-3).
- **Pending (separate)** = count/sum of `pending` / `payment_pending` rows, surfaced apart from net
  so totals reflect only confirmed money movement (EDGE-2). Failed attempts before a success are not
  double-counted (EDGE-3).

**Copy / Labels:**

- "Charged: ₾<amount>" / "ჩამოჭრილი: ₾<amount>".
- "Refunded: ₾<amount>" / "დაბრუნებული: ₾<amount>".
- "Net: ₾<amount>" / "წმინდა: ₾<amount>".
- "Pending (not in net): <n> / ₾<amount>" / "მოლოდინში (წმინდაში არ შედის): <n> / ₾<amount>".

**Empty / error states:**

- No confirmed money for the day → all totals show ₾0.00 (charged / refunded / net), pending shown
  if any (EDGE-1).

### Empty state

**Entry point:** Selected date/filter has no matching rows (EDGE-1).

**Layout:** A friendly empty panel in place of the table, with the totals strip zeroed above it.

**Components:**

- Message that there are no payments/refunds for the selected day.
- Zeroed totals (₾0.00 charged / refunded / net).
- The filter bar remains so the operator can pick another day.

**Copy / Labels:**

- Title: "No payments for this day" / "ამ დღისთვის გადახდები არ არის".
- Body: "Try another date." / "სცადეთ სხვა თარიღი."

**Empty / error states:**

- This is itself the empty state; it is explicitly **not** an error (EDGE-1).

---

## Flow Diagram

<!-- ASCII; reconciliation is the read-only landing that feeds J6. -->

```
J6 — Refund (app_map) starts here: Reconciliation → (drill in) → Settled payment detail → …

  /console/payments  (Reconciliation list — READ-ONLY)
        │
        ├─ Filters (date / status) ──▶ re-query ──▶ list + Daily totals recompute
        │                                              (AC-2 / AC-3)
        │
        ├─ rows present ──▶ Reconciliation list + Daily totals summary
        │                     │  charged / refunded / net (GEL); pending shown SEPARATELY (EDGE-2)
        │                     │  failed attempts listed, counted once (EDGE-3)
        │                     │
        │                     └─(click a settled payment)──▶ Settled payment detail (us_refund)
        │                                                     [leaves the read-only view]
        │
        └─ no rows for day ──▶ Empty state + zeroed totals (₾0)   (EDGE-1)
```

No path on this screen creates, charges, or reverses anything (AC-4) — the only navigation off it is
the read drill-in to a payment detail (where any actual refund is a separate, audited action owned by
us_refund).

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **WCAG AA:** the table, status chips, and totals meet AA contrast; status is conveyed by **text +
  chip shape/icon**, not color alone (succeeded/failed/pending must be distinguishable without
  color).
- **Read-only is enforced in the UI, not just the API:** there are no mutating controls on this
  screen (AC-4); the drill-in link is the sole interactive affordance and it navigates, it doesn't
  act.
- **Filters announce results:** applying a date/status filter announces the new row count and updated
  totals via an aria-live region so a screen-reader operator hears "12 rows, ₾340 net" after
  filtering.
- **Keyboard navigation:** filter controls and the table (including drill-in links) are fully
  keyboard operable; the table uses proper header associations so screen readers can read each cell
  in context.
- **Totals legibility:** net is visually primary; pending is rendered as a clearly separate,
  secondary figure so it is never mistaken for confirmed takings (EDGE-2).
- **Loading state:** while a filtered query resolves, the table shows a non-blocking loading state
  (skeleton/spinner) announced via aria-live; totals update only once data lands.
- **Bilingual + GEL:** all labels, chips, and totals ship Georgian + English; every amount is shown
  as ₾ GEL.

## Open Questions

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** Carried from spec. This view reads
  Nanuna's own `PAYMENTS` / `REFUNDS` rows (processor-agnostic at the data layer), but true
  end-of-day reconciliation balances against the **processor's settlement report**, whose
  format/availability — and therefore any future side-by-side "our totals vs. processor totals"
  presentation — depends on the processor, which is OPEN. Deferred until `/sdlc-research` +
  `/sdlc-stack` pick the processor.
- **Q-2: Export / accounting handoff.** Whether reconciliation eventually needs CSV export or a sync
  to external accounting is deferred beyond v1 (OOS-3) — no export control is shown in this view.

## Decisions Log

- **Reconciliation is the `/console/payments` landing; refund hangs off its drill-in.** Per the
  app_map Route Map, `/console/payments` is the Reconciliation screen and
  `/console/payments/:paymentId/refund` (us_refund) is reached by drilling into a settled payment.
  Rationale: one Payments area, with the read-only roll-up as the entry and the money-moving action
  one click deeper. Rejected: a separate top-level "refunds" screen unconnected to reconciliation.
- **Pending money is surfaced but excluded from net.** Per EDGE-2, `pending` / `payment_pending` rows
  appear in the list and as a separate pending figure, never inside charged/net. Rationale: totals
  must reflect only confirmed money movement so reception can balance against the processor; pending
  is information, not takings. Rejected: folding pending optimistically into net.
- **All attempts are shown; only succeeded amounts count once.** Failed attempts before a success
  remain visible for audit transparency (EDGE-3) but are not summed into totals. Rationale: the list
  is an audit surface as well as a balance tool; hiding failed attempts would lose transparency,
  while counting them would distort totals. Rejected: collapsing attempts to only the final outcome.
- **No mutating affordances at all on this screen.** The only interactive element that leaves the
  page is the read drill-in to a payment detail. Rationale: AC-4 makes read-only a hard guarantee;
  keeping zero mutating controls here removes any chance of an accidental money move. Rejected: an
  inline "refund" action in the table row.
