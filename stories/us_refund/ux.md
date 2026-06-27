---
story_id: us_refund
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Issue a refund post-settlement

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

Refund is a **Reception/Admin console Payments** surface within **J6 — Refund (post-settlement)**
(Reconciliation / Settled payment detail → Issue refund (full/partial) + reason → Refund
confirmation; branch: not settled → use void). Screens live under `/console/payments`
(`auth, role:reception_admin`), with the refund action at
`/console/payments/:paymentId/refund`. A refund **moves money** (operator-only, fully audited),
unlike the read-only reconciliation view. Money is **GEL**; copy is **Georgian + English**;
**WCAG AA**.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. -->

### Settled visit / payment detail

**Entry point:** Drilling into a `succeeded` `PAYMENTS` row from the Reconciliation list
(`/console/payments`, owned by us_payment_reconciliation) — the app_map "Settled payment detail"
screen. This is the launch point for J6.

**Layout:** Detail panel for one settled payment: header with visit + charged total; a
**refundable-balance** figure; the original/charge metadata; and a primary "Issue refund" action
(present only when refundable balance > 0 and the payment is settled).

**Components:**

- Payment header: visit reference, `amount_gel` charged (GEL), settled status, masked card (brand +
  •••• last4 — never the token, §M+2), timestamp.
- **Refundable balance** = `PAYMENTS.amount_gel` − sum of `succeeded` (and in-flight) refunds (AC-3,
  EDGE-1). Shown prominently in GEL.
- History of prior refunds against this payment (amount, reason, operator, status), if any.
- Primary action: **Issue refund** → Issue refund screen.

**Copy / Labels:**

- Title: "Payment detail" / "გადახდის დეტალები".
- Refundable: "Refundable balance: ₾<amount>" / "დასაბრუნებელი ნაშთი: ₾<amount>".
- Action: "Issue refund" / "თანხის დაბრუნება".

**Empty / error states:**

- Fully refunded (balance ₾0, EDGE-4): the "Issue refund" action is hidden/disabled with "Fully
  refunded" / "სრულად დაბრუნებულია".
- Payment not settled (`open` / `payment_pending`): the refund action is not offered here — routes to
  the **Refund-not-allowed notice** (AC-4).

### Issue refund (full / partial)

**Entry point:** "Issue refund" from the payment detail (AC-1 / AC-2). Route
`/console/payments/:paymentId/refund`.

**Layout:** Form panel: a full-vs-partial choice, an amount entry (for partial), a required reason,
and a confirm action. The refundable balance is shown live as the ceiling.

**Components:**

- **Refund type toggle**: "Full refund" (defaults the amount to the full refundable balance) vs.
  "Partial refund" (reveals the amount field) — AC-1 / AC-2. A partial may be entered as a specific
  amount or selected from line-item values where surfaced.
- **Amount field** (partial only), in GEL, validated against the live refundable balance — cannot
  exceed it (AC-3, EDGE-1, EDGE-4).
- **Reason field** (required, AC-1/AC-2). Free-text vs. enum is deferred (Q-2) — rendered as a
  text field for now with a note that it may become a select.
- Confirm: **Issue refund** (disabled until amount valid + reason present). Carries an idempotency
  anchor so a double-click is a no-op (EDGE-2).
- `created_by` is the authenticated operator, captured automatically (AC-5) — shown as "Issued by:
  <operator>" but not editable.

**Copy / Labels:**

- Title: "Issue a refund" / "თანხის დაბრუნება".
- Type: "Full" / "სრული"; "Partial" / "ნაწილობრივი".
- Amount: "Amount to refund (₾)" / "დასაბრუნებელი თანხა (₾)".
- Reason: "Reason (required)" / "მიზეზი (სავალდებულო)".
- Confirm: "Issue refund" / "დაბრუნების გაცემა".

**Empty / error states:**

- Amount > refundable balance → inline error "Exceeds refundable balance (₾<remaining>)" /
  "აღემატება დასაბრუნებელ ნაშთს", confirm blocked, **no** processor call (AC-3).
- Missing reason → inline required error, confirm blocked.
- Submitting (processor round-trip) → busy state on confirm; outcome routes to confirmation or
  failed.

### Refund confirmation

**Entry point:** Processor confirms the reversal (`REFUNDS.status: pending → succeeded`, AC-1/AC-2).

**Layout:** Success panel: affirmation, refunded amount, reason, the **updated** refundable balance,
and a return to payment detail / reconciliation.

**Components:**

- Success affirmation + refunded `amount_gel` (GEL) and reason.
- Updated refundable balance (decremented by this refund).
- "Back to payment" / "Back to reconciliation" actions.

**Copy / Labels:**

- Title: "Refund issued" / "თანხა დაბრუნდა".
- Body: "₾<amount> refunded to the card." / "₾<amount> დაბრუნდა ბარათზე."
- Updated balance: "Remaining refundable: ₾<amount>" / "დარჩენილი დასაბრუნებელი: ₾<amount>".

**Empty / error states:**

- If this refund brought the balance to ₾0, the detail it returns to shows "Fully refunded" and no
  further refund action (EDGE-4).

### Refund failed

**Entry point:** Processor declines/errors the reversal (`REFUNDS.status = failed`, AC-6).

**Layout:** Error panel: clear failure, confirmation that **no money moved**, and a retry action.

**Components:**

- Error band: refund could not be processed; no money has moved (AC-6).
- Redacted reason where safe (never card data, §M+2).
- **Retry** action → back to Issue refund (idempotency anchor prevents a duplicate if the original
  actually went through — EDGE-2/EDGE-3).

**Copy / Labels:**

- Title: "Refund failed" / "დაბრუნება ვერ მოხერხდა".
- Body: "The processor declined the refund. No money was moved. You can try again." / "პროცესორმა
  უარყო დაბრუნება. თანხა არ გადახდილა. სცადეთ ხელახლა."
- Retry: "Try again" / "ხელახლა ცდა".

**Empty / error states:**

- This screen is the failure state; `REFUNDS.status = failed`, no balance change.

### Refund-not-allowed notice

**Entry point:** An operator attempts a refund on a visit that has not settled (no `succeeded`
`PAYMENTS` row — `open` / `payment_pending`), AC-4.

**Layout:** Notice panel explaining refunds are post-settlement only, directing to a **void**
(billing, us_void_line_item) for pre-settlement corrections.

**Components:**

- Explanation + the §10 distinction (before settlement = void; after = refund).
- Link/guidance toward the void flow on the Visit Tab (owned by us_void_line_item).

**Copy / Labels:**

- Title: "Can't refund yet" / "დაბრუნება ჯერ შეუძლებელია".
- Body: "This visit hasn't settled. To correct a charge before payment, void the line item instead."
  / "ვიზიტი ჯერ არ გადახდილა. გადახდამდე შესწორებისთვის გააუქმეთ ხაზი (void)."

**Empty / error states:**

- This is itself the blocked state; no `REFUNDS` row is created (AC-4).

---

## Flow Diagram

<!-- ASCII; J6 — Refund (post-settlement). -->

```
J6 — Refund (app_map): Reconciliation/Settled payment detail → Issue refund → Refund confirmation

  /console/payments (Reconciliation list, us_payment_reconciliation)
        │ (drill into a settled payment)
        ▼
  Settled visit / payment detail   (refundable balance shown)
        │
        ├─ payment NOT settled ───────────────▶ Refund-not-allowed notice  (AC-4)
        │                                          └▶ use VOID (us_void_line_item, billing)
        │
        ├─ fully refunded (balance ₾0) ───────▶ "Fully refunded" — no action  (EDGE-4)
        │
        └─ refundable > 0 ──[Issue refund]──▶ Issue refund (full / partial) + reason
                                                    │
                          amount > balance ────────┤── inline error, blocked, no processor call (AC-3)
                          missing reason ──────────┤── inline required error
                                                    │ (valid; idempotency anchor — EDGE-2)
                                                    ▼
                                           [reversal @ processor]
                                                    │
                              success ──────────────┤──▶ Refund confirmation  (status: succeeded, AC-1/AC-2)
                                                    │       └▶ updated refundable balance
                              failure ──────────────┴──▶ Refund failed  (status: failed, no money moved, AC-6)
                                                            └▶ [Try again] ──▶ Issue refund
```

Concurrent partial refunds that together exceed the balance (EDGE-1) are reconciled atomically below
the UI; the second one surfaces the same "exceeds refundable balance" error rather than both
succeeding.

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **WCAG AA:** form labels, the live refundable-balance, and error/success bands meet AA contrast;
  validation errors are text + icon (not color-only); the destructive nature of "Issue refund" is
  conveyed in copy, not solely styling.
- **Keyboard navigation:** Issue-refund form is fully keyboard operable — type toggle → amount
  (partial) → reason → Issue refund; the confirm button reflects its disabled state to assistive
  tech (aria-disabled with the reason) until amount + reason are valid.
- **Live validation:** the amount field validates against the refundable balance on input and on
  blur, announcing "Exceeds refundable balance" via an aria-live region; this guards the client
  before the server's atomic AC-3 / EDGE-1 enforcement.
- **Double-submit protection:** Issue refund disables on submit and carries an idempotency anchor, so
  a double-click or a retry after Refund-failed cannot create two reversals (EDGE-2).
- **No sensitive data:** card is shown only as brand + •••• last4; the processor reference/token is
  never rendered or logged (§M+2).
- **Loading states:** processor round-trip shows a busy confirm state announced via aria-live;
  outcome resolves to confirmation or failed.
- **Bilingual + GEL:** every label/message ships Georgian + English; all amounts shown as ₾ GEL.

## Open Questions

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** Carried from spec. Whether the
  processor supports native partial reversals (affecting whether partial-refund UI is one-shot or
  needs a different model), how disputes/chargebacks are reported back into the refundable balance
  (EDGE-3), refund settlement latency (whether confirmation is immediate or async), and the reversal
  API shape all depend on the processor, which is OPEN. The full/partial form and failure handling are
  written abstractly until `/sdlc-research` + `/sdlc-stack` pick a GEL-capable, tokenizing processor.
- **Q-2: Refund reason taxonomy.** Whether `REFUNDS.reason` is free text or a fixed enum (for
  reconciliation/reporting) is deferred to tech — the reason field is rendered as free text for now
  and may become a select.

## Decisions Log

- **Refund lives on a dedicated console Payments route, drilled into from reconciliation.** The flow
  starts at the app_map "Settled payment detail" reached from the Reconciliation list, with the action
  at `/console/payments/:paymentId/refund` (app_map Route Map). Rationale: J6 begins from
  reconciliation; the operator finds the payment, then refunds it. Rejected: a refund entry point on
  the Visit Tab (that's where voids live, pre-settlement — D-2).
- **Full/partial is a single form with a type toggle, balance-capped.** One Issue-refund screen
  handles both modes (D-1, AC-1/AC-2), with the amount always capped at the live refundable balance.
  Rationale: same audited action, same reason capture; a toggle is simpler than two screens. Rejected:
  separate full and partial screens.
- **Refundable balance is shown everywhere money decisions are made.** It appears on the payment
  detail, as the cap on the amount field, and updated on confirmation. Rationale: AC-3 / EDGE-1 /
  EDGE-4 all hinge on "what's left to refund"; making it omnipresent prevents over-refund attempts.
  Rejected: showing only the original charged amount.
- **Pre-settlement attempts are redirected, not silently disabled.** AC-4 surfaces an explicit
  Refund-not-allowed notice pointing to the void flow rather than just greying out the action.
  Rationale: the void-vs-refund distinction (§10, D-2) is non-obvious to operators and worth teaching
  in place. Rejected: a disabled action with no explanation.
