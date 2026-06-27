---
story_id: us_close_visit
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Close visit & finalize the tab

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!--
This story's delta lands on the canonical **Visit Tab** screen (app_map ★, route
/console/visits/:visitId). Per the app_map merge, this story does NOT redefine the Visit Tab — it
adds the tab-review-before-close state, the Close action + confirmation, the children-still-in-care
blocker, and the settlement outcome on the shared surface. Journey: J3 — Reception visit lifecycle
(the spine, §1), final step (close → settlement). Settlement money movement and payment_pending
resolution are owned by payments (us_settle_visit).
-->

## Screen Inventory

### Visit Tab (canonical) — CLOSE / review delta

> app_map screen: **Visit Tab (canonical)** ★ (route `/console/visits/:visitId`). Shared surface for
> us_open_visit / us_post_charges / us_void_line_item / us_close_visit. This story owns the
> **pre-close review state** (final tab + VAT-inclusive total) and the **Close visit** action. The
> line-items table, posting, and void marks are owned by sibling deltas.

**Entry point:** Reception is on the mother's `open` Visit Tab when she leaves and reviews the final
tab before closing (AC-1). The **Close visit** action is the primary terminal action in the tab's
action bar.

**Layout:** Console shell. Visit header (mother, **Open** pill). Body: the full line-items table
(service / childcare / café / retail; voided rows struck and excluded). Prominent **Total (VAT incl.)**
summary. Action bar: **Close visit** primary action.

**Components:**

- Final line-items review table (read-state of us_post_charges + us_void_line_item rows).
- **Total (VAT incl.)** = sum of `voided_at IS NULL` items, GEL, VAT-inclusive, no tips (AC-1, §M+1).
  Voided rows shown but excluded.
- **Close visit** primary button.
- An at-a-glance in-care indicator if any child is still `in_care` (pre-empts the blocker — AC-3).

**Copy / Labels:**

- Action: **Close visit** (ვიზიტის დახურვა).
- Total: **Total to settle (VAT incl.)** / **გადასახდელი ჯამი (დღგ-ის ჩათვლით)** — **₾<total>**.
- In-care pre-warning chip: **"Children still in care"** (ბავშვები ჯერ მოვლაშია).

**Empty / error states:**

- Zero-total close (AC-4): a visit with no non-voided items shows **Total: ₾0.00**; Close is still
  allowed and triggers a no-op settlement.
- Already-closed / settled (AC-5, EDGE-5): the **Close** action is not offered on a non-`open` visit;
  the tab shows the settlement outcome instead (below). Re-invoking close is an idempotent no-op.

### Close visit confirmation

> app_map screen: **Close visit confirmation** ([us_close_visit]). Confirm close → finalize → settle.

**Entry point:** Operator clicks **Close visit** on an `open` tab whose children (if any) are all
released (AC-1).

**Layout:** A confirm dialog over the Visit Tab summarizing the finalized total and what close does
(finalize tab → trigger settlement against the mother's wallet).

**Components:**

- Final **Total (VAT incl.)** restated for confirmation.
- Explanatory copy: closing finalizes the tab and charges the mother's wallet once.
- **Close & settle** confirm; **Cancel** secondary.

**Copy / Labels:**

- Dialog title: **Close visit and settle ₾<total>?** (დავხუროთ ვიზიტი და გადავიხადოთ ₾<total>?)
- Body: **"This finalizes the tab and charges the mother's wallet once. This can't be undone —
  post-settlement corrections are refunds."**
- Confirm: **Close & settle** (დახურვა და გადახდა).

**Empty / error states:**

- If a child slips into `in_care` between review and confirm (EDGE-1 race / concurrent state), confirm
  is rejected and the **Children-still-in-care blocker** is shown instead; the visit stays `open`
  (AC-3), no total finalized, no audit event.
- Concurrent double-close (EDGE-2): the loser observes the visit already left `open` and the dialog
  resolves to the settlement-outcome view (no re-sum, no second settlement, idempotent — AC-5).

### Children-still-in-care blocker

> app_map screen: **Children-still-in-care blocker** ([us_close_visit, us_childcare_metering]). The
> §10 safety gate.

**Entry point:** Operator attempts to close while at least one `CUSTODY_RECORD.status = in_care`
(AC-3, EDGE-1).

**Layout:** A blocking dialog / panel that replaces the close confirmation. Lists the children still
in care and routes the operator to release them.

**Components:**

- List of children still `in_care` (named — AC-3), each with their assigned Nanuna if available.
- A link / action to the **Pickup / release** flow (`/console/childcare/release`, us_child_release).
- Acknowledge / **Back to tab** action — close cannot proceed.

**Copy / Labels:**

- Title: **Can't close — children still in care** (ვერ დაიხურება — ბავშვები ჯერ მოვლაშია).
- Body: **"Release all children before closing this visit:"** followed by the named list.
- Action: **Go to release** (გასაშვებად გადასვლა) · **Back to tab** (ანგარიშზე დაბრუნება).

**Empty / error states:**

- This screen IS the error/blocked state for close. The visit stays `open`; no total, no settlement,
  no `visit.closed` audit (AC-3). Safety release is deliberate (D-2) — never auto-released here.

### Settlement outcome

> app_map screen: **Settlement outcome** ([us_close_visit, us_settle_visit]). Settled vs
> payment_pending result returned from payments.

**Entry point:** After a successful close, settlement runs (cross-service to payments — AC-2) and its
result is shown on the tab (AC-2: status set by payments, not billing).

**Layout:** The Visit Tab updates: status pill changes to **Settled** or **Payment pending**, with an
outcome banner. The line items become read-only; the void action disappears (us_void_line_item AC-3).

**Components:**

- Status pill: **Settled** (success) or **Payment pending** (needs resolution).
- Outcome banner with the finalized total and result.
- On `payment_pending`: a link to the payments resolution path (alt card / manual — owned by
  us_settle_visit; spec Q-1).

**Copy / Labels:**

- Settled banner: **"Visit settled — ₾<total> charged."** (ვიზიტი გადახდილია — ₾<total>.)
- Payment-pending banner: **"Charge didn't go through — payment pending. Resolve payment."**
  (გადახდა ვერ შესრულდა — მოლოდინში. გადახდის მოგვარება.)

**Empty / error states:**

- `payment_pending` is a returned outcome, not a billing failure — billing's close still succeeded
  (total finalized, visit closed); resolution lives in payments (EDGE-4, OOS-1). The banner routes
  there rather than implying close failed.
- No card on file at settle is surfaced by payments (us_settle_visit) — this tab shows the
  payment_pending outcome and links onward.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map journey J3; outcome handed to payments. -->

```
J3 — Reception visit lifecycle (the spine), final step: CLOSE → SETTLEMENT

[Visit Tab (open)] review final tab + Total (VAT incl.) ──click "Close visit"
        │
        ▼
   (any child still in_care?)
        │
   YES ─┴──► [Children-still-in-care blocker] names children → Go to release (us_child_release)
        │         visit stays OPEN; no total; no settlement; no audit            (AC-3, EDGE-1, D-2)
        │
   NO ──► [Close visit confirmation] "Close & settle ₾<total>?"
        │         │ confirm
        │         ▼
        │   finalize Total = Σ non-voided items (VAT incl., no tips)             (AC-1, AC-4 zero-total)
        │   mark closed (closed_at/by); visit.closed audit                       (AC-1)
        │   trigger settlement (payments, idempotency=visit) — billing ≠ charge  (AC-2)
        │         │
        │         ▼
        │   [Settlement outcome] ──► Settled ✓  "₾<total> charged"
        │                       └──► Payment pending → resolve in payments       (EDGE-4 → us_settle_visit)
        │
   already settled/closed ──► no-op; show settlement outcome; no re-sum/re-settle (AC-5, EDGE-5)
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. WCAG AA. -->

- **Close is a guarded, irreversible action:** the confirmation restates the total and warns it can't
  be undone (corrections become refunds). The **Close & settle** button disables + spinner on click
  to prevent a double-close (defense over the visit-derived idempotency key — EDGE-2, AC-2/§M+3.4).
- **Safety gate is hard, not a warning:** the children-in-care blocker cannot be dismissed-to-proceed
  — there is no "close anyway" (D-2 rejected warn-but-allow). The only forward path is releasing the
  children.
- **Settlement is async-aware:** after confirm, show a brief "Finalizing…" state while settlement
  resolves, then reveal the Settled / Payment-pending outcome via `aria-live="polite"`.
- **Keyboard navigation:** the close confirmation and the blocker trap focus; focus opens on the safe
  default (Cancel / Back to tab) so an accidental Enter doesn't settle. Esc cancels. The "Go to
  release" link is keyboard-reachable.
- **WCAG AA:** status pill (Open / Settled / Payment pending) conveys state by text + shape, not color
  alone (contrast ≥ 4.5:1). The payment-pending banner uses an icon + text. Named in-care children are
  read by assistive tech. Touch targets ≥ 44px.
- **Bilingual + currency:** Georgian + English labels; the total and charged amount are ₾ (GEL),
  VAT-inclusive, no tips, never a separate VAT line (§M+1).

## Open Questions

- **Q-1 (carried from spec Q-1):** The `payment_pending` desk workflow (alternate card / manual
  handling) is owned by payments (us_settle_visit). This delta only links the outcome banner onward;
  confirm the exact resolution entry point.
- **Q-2 (carried from spec Q-2):** Whether close calls payments synchronously or emits
  `billing.visit.closed` consumed by payments is a tech/integration choice (`/sdlc-tech`). UX shows a
  "Finalizing…" state either way and reveals the outcome when known.

## Decisions Log

- **UX-D1: Close, review, blocker, and outcome all live on the canonical Visit Tab.** Per app_map's
  Visit-Tab merge, this delta adds the terminal close flow to the shared surface rather than a new
  screen. Rationale: close finalizes the same tab the operator has been building (§1 spine; §10).
- **UX-D2: The in-care safety gate is a hard block with no override.** Mirrors spec D-2 / AC-3 — the
  only forward path is releasing the children (links to us_child_release). Rejected: a "close anyway"
  override or auto-release — breaks the safety chain of custody (spec D-2 rejected alternatives).
- **UX-D3: payment_pending is shown as a returned outcome, not a close failure.** Billing's close
  succeeds independently; the tab surfaces Settled vs Payment pending and routes pending to payments
  (spec AC-2, EDGE-4, OOS-1). Rationale: keeps the billing/payments boundary clear to the operator.
