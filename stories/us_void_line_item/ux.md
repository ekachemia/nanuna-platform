---
story_id: us_void_line_item
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Void a line item pre-settlement

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!--
This story's delta lands on the canonical **Visit Tab** screen (app_map ★, route
/console/visits/:visitId). Per the app_map merge, this story does NOT redefine the Visit Tab — it
adds the per-row VOID action, the reason-capture step, and the voided-item display on the shared
surface. Journey: J3 — Reception visit lifecycle (the spine, §1), the pre-settlement correction step;
the post-settlement correction path is the refund journey J6 (us_refund).
-->

## Screen Inventory

### Visit Tab (canonical) — VOID delta

> app_map screen: **Visit Tab (canonical)** ★ (route `/console/visits/:visitId`). Shared surface for
> us_open_visit / us_post_charges / us_void_line_item / us_close_visit. This story owns the **per-row
> Void action** on non-voided pre-settlement line items and the **voided-item display**. The table
> itself and posting are owned by sibling deltas.

**Entry point:** Reception is on an `open` Visit Tab reviewing the line items. Each non-voided
line item carries a **Void** action (AC-1). Only available while the visit is `open` (AC-3).

**Layout:** Console shell, the same line-items table from us_post_charges. Each `voided_at IS NULL`
row gains a trailing **Void** action. Voided rows render struck-through / dimmed with their reason
visible.

**Components:**

- Per-row **Void** action on each live (non-voided) line item.
- Voided-row treatment: struck-through item + amount, a **Voided** badge, the captured **reason**, and
  the voiding operator (visible/expandable).
- Running **Total (VAT incl.)** decrements when a row is voided (voided items excluded — AC-1,
  us_close_visit AC-1).

**Copy / Labels:**

- Row action: **Void** (გაუქმება).
- Voided badge: **Voided** (გაუქმებული).
- Reason label on the row: **Reason:** (მიზეზი:).

**Empty / error states:**

- On a `settled` / `payment_pending` visit, the **Void** action is **not** offered on any row
  (AC-3); instead a hint links to the refund path: **"This visit is settled — corrections are now
  refunds."** (links to J6 / us_refund).
- Attempting to void after the visit has just settled (EDGE-1 race): the action is rejected with the
  same "use refund" message; the row is unchanged.
- Re-voiding an already-voided row: no **Void** action is shown on voided rows (idempotent — AC-5);
  the row simply stays voided.

### Void line item (reason)

> app_map screen: **Void line item (reason)** ([us_void_line_item]). The required-reason capture step.

**Entry point:** Operator clicks **Void** on a live line item (AC-1, AC-2).

**Layout:** A small confirm dialog over the Visit Tab. Shows the item being voided (description +
amount) for confirmation, a **required reason** field, and **Void** / **Cancel** actions.

**Components:**

- Read-only summary of the target line item (description, type, amount).
- **Reason** input (required). Spec Q-1 leaves free-text vs picklist open — UI uses a free-text field
  with room to support a picklist later (see Open Questions).
- **Void** confirm (destructive styling) — disabled until a non-empty reason is entered.
- **Cancel** secondary.

**Copy / Labels:**

- Dialog title: **Void this charge?** (გავაუქმოთ ეს დარიცხვა?)
- Reason field label: **Reason (required)** (მიზეზი (სავალდებულო)).
- Confirm: **Void charge** (დარიცხვის გაუქმება).
- Helper: **"The charge stays on the tab marked voided and is excluded from the total."**

**Empty / error states:**

- Empty / whitespace-only reason (AC-2, EDGE-3): the **Void** button stays disabled; on attempted
  submit show inline **"A reason is required to void a charge."** No `voided_at` is set, no audit
  written.
- Concurrent / double void (EDGE-4): if the item was already voided by another session, the dialog
  resolves to a no-op and closes; the row shows the original void metadata (AC-5).

### Voided-item display

> app_map screen: **Voided-item display** ([us_void_line_item]). The post-void appearance of the row.

**Entry point:** After a successful void (AC-1), the row updates in place on the Visit Tab.

**Layout:** In-table row treatment (not a separate screen) — struck-through, dimmed, with a **Voided**
badge, the reason, and the voiding operator.

**Components:**

- Struck-through description + amount; **Voided** badge.
- Captured **reason** shown inline or via an expand/tooltip.
- The row's amount is visibly excluded from the running total.

**Copy / Labels:**

- **Voided** badge (გაუქმებული); **Reason:** prefix; optionally **"voided by <operator>"** on expand.

**Empty / error states:**

- A voided row is never re-actionable from the tab (no second void; AC-5). It remains visible (not
  deleted — D-2) as the audit-faithful record.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map journeys J3 (void) and J6 (refund). -->

```
J3 — Reception visit lifecycle (the spine), step: PRE-SETTLEMENT CORRECTION (VOID)

[Visit Tab (open)] ──click "Void" on a live row──► [Void line item (reason) dialog]
        ▲                                                  │ enter required reason → Void
        │                                                  ▼
        │                                        (reason non-empty AND visit still open?)
        │                                                  │
        │                    YES ──► row → [Voided-item display] (struck, reason shown); Total ↓ (AC-1)
        │                                                  │
        │                    EMPTY REASON ──► inline "A reason is required"; no change   (AC-2, EDGE-3)
        │                                                  │
        │                    VISIT SETTLED (race) ──► reject "settled — use refund" ──► J6 (us_refund) (AC-3, EDGE-1)
        │                                                  │
        │                    ALREADY VOIDED (race) ──► no-op; original void kept        (AC-5, EDGE-4)
        │
   note: voiding a service/childcare line item removes only the charge — it does NOT
         un-render the booking or reopen the custody record                            (EDGE-2)
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. WCAG AA. -->

- **Required-reason gate is enforced in the UI and server:** the **Void** confirm stays disabled
  until a non-empty (trimmed) reason exists; the server still re-validates (AC-2). UI mirrors but
  doesn't replace the rule.
- **Void is destructive-styled but reversible-by-record:** confirm uses caution styling, with helper
  copy clarifying the charge is *kept and marked voided*, not deleted (D-2) — so operators aren't
  afraid of losing the record.
- **Total update is announced:** when a void lands, the running total decrement is announced via
  `aria-live="polite"` ("Charge voided — total now ₾<new total>.").
- **Keyboard navigation:** the void dialog traps focus; focus opens on the reason field; Tab → Void /
  Cancel; Esc cancels and returns focus to the row's Void action. Voided rows expose their reason to
  assistive tech via accessible text, not color/strike alone.
- **WCAG AA:** voided state is conveyed by the **Voided** badge text + strike + reason, never color
  alone (contrast ≥ 4.5:1). Disabled confirm button has an accessible name explaining why ("enter a
  reason to void"). Touch targets ≥ 44px.
- **Bilingual + currency:** Georgian + English labels; amounts ₾ (GEL), VAT-inclusive (§M+1).

## Open Questions

- **Q-1 (carried from spec Q-1):** Void reason as free text vs a picklist of common reasons — UX
  decision. This delta uses a free-text required field; a picklist (optionally "Other → free text")
  can layer on without changing the flow.
- **Q-2 (carried from spec Q-2):** Whether any role beyond `reception_admin` can void — v1 scopes to
  reception (§3). If admin/nanuna voids are added later, the per-row action's visibility is
  role-gated.

## Decisions Log

- **UX-D1: Void is a per-row action on the canonical Visit Tab.** Per app_map's Visit-Tab merge, the
  void affordance, reason dialog, and voided display attach to the shared surface — not a new screen.
  Rationale: corrections happen in-context on the tab being reviewed (§10).
- **UX-D2: Voided rows stay visible, struck-through with reason.** Mirrors spec D-2 (soft mark, not
  delete; required reason). Rationale: an audit-faithful tab where the operator (and later the
  receipt/audit) can see what was charged then removed. Rejected: hiding/deleting voided rows — loses
  the visible correction trail.
- **UX-D3: Post-settlement, void is replaced by a refund link, not an error dead-end.** On a settled
  visit the tab offers no void action and points to the refund path (J6 / us_refund), matching spec
  AC-3. Rationale: route the operator to the right correction tool instead of just blocking.
