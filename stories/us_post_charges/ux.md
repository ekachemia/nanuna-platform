---
story_id: us_post_charges
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Post charges to the tab

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!--
This story's delta lands on the canonical **Visit Tab** screen (app_map ★, route
/console/visits/:visitId). Per the app_map merge, this story does NOT redefine the Visit Tab — it
describes the POST-CHARGE action on the shared surface (the café/retail picker + posted-charge
feedback) and how event-driven service/childcare line items appear on the same tab with no operator
UI. Journey: J3 — Reception visit lifecycle (the spine, §1), the "charges accrue" step.
-->

## Screen Inventory

### Visit Tab (canonical) — POST-CHARGE delta

> app_map screen: **Visit Tab (canonical)** ★ (route `/console/visits/:visitId`). Shared surface for
> us_open_visit / us_post_charges / us_void_line_item / us_close_visit. This story owns the
> **line-items table populated with charges** and the **Post café/retail** action that adds to it.
> Open/empty state is in us_open_visit; void marks and close are in their sibling deltas.

**Entry point:** Reception is already on an `open` Visit Tab (landed from us_open_visit). The
**Post charge** action lives in the tab's action bar. Service (`booking.done`) and childcare
(`custody.released`) line items appear here automatically with no operator action (AC-2, AC-3).

**Layout:** Console shell. Visit header (mother, **Open** pill, running total). Body: the line-items
table — now showing rows of all four `type`s as they accrue. Action bar: **Post café/retail charge**
button (this story), alongside Close (us_close_visit).

**Components:**

- Line-items table. Columns: **Item / description**, **Type** badge (`service` · `childcare` · `cafe`
  · `retail`), **Amount (₾)**. One row per `LINE_ITEM`. Source-driven rows (service/childcare) and
  reception-posted rows (café/retail) render in the same table, distinguished by the type badge.
- **Post café/retail charge** action button (opens the picker, below).
- Running **Total (VAT incl.)** updates as rows accrue (GEL, VAT-inclusive — §M+1).
- Per-row void affordance is contributed by us_void_line_item (not this story).

**Copy / Labels:**

- Action: **Post café / retail charge** (კაფე / საცალო დარიცხვის დამატება).
- Type badges: **Service** (სერვისი) · **Childcare** (ბავშვის მოვლა) · **Café** (კაფე) · **Retail** (საცალო).
- Amount column header: **Amount (₾, VAT incl.)**.

**Empty / error states:**

- Tab with no charges yet = the open empty state (owned by us_open_visit).
- Service/childcare rows arriving while the operator watches: announce politely (see Interaction).
- A duplicate event delivery does NOT add a second row (EDGE-2, de-dup on `source_ref`) — the table
  is unchanged; no error shown to the operator.

### Post café/retail charge (picker)

> app_map screen: **Post café/retail charge** ([us_post_charges]). The picker overlay/panel for
> selecting active CATALOG_ITEMS and quantity.

**Entry point:** Operator clicks **Post café / retail charge** on the open Visit Tab (AC-1).

**Layout:** A panel / modal over the Visit Tab. Top: a searchable list of **active** café & retail
items (only `active = true` — AC-4, EDGE-4; sourced from us_cafe_retail_catalog). Each item shows
name, kind badge, price. A quantity control. A **Post** confirm action.

**Components:**

- Item search / filter field (search-as-you-type over active catalog items).
- Item list: name · kind (Café/Retail) badge · **price_gel** (₾, VAT-inclusive). Inactive items are
  not listed at all (AC-4).
- Quantity stepper (default 1; spec Q-1 leaves quantity-vs-one-row-per-unit to tech — UI shows a qty
  field).
- **Post charge** primary button; **Cancel** secondary.
- Live preview of the line amount = price × qty as quantity changes.

**Copy / Labels:**

- Panel title: **Post café / retail charge** (კაფე / საცალო დარიცხვის დამატება).
- Search placeholder: **Find an item** (მოძებნე ნივთი).
- Quantity: **Qty** (რაოდენობა).
- Confirm: **Post charge** (დარიცხვა).
- Empty result: **"No matching active items."** (აქტიური ნივთი ვერ მოიძებნა.)

**Empty / error states:**

- No active items in catalog: **"No active café or retail items. Add items in Catalog."** (links to
  /console/catalog/cafe-retail — us_cafe_retail_catalog) — picker has nothing to post.
- Visit not open / closed during the post (EDGE-3, race with close): the post is rejected with
  **"This visit is closed — charges can no longer be posted. Post-close corrections are refunds."**
  The picker closes back to the now-finalized tab; no row is added (AC-4).
- An item that was deactivated since the picker opened (EDGE-4): posting is rejected with
  **"That item is no longer available."**; refresh removes it from the list.

### Charge posted confirmation

> app_map screen: **Charge posted confirmation** ([us_post_charges]).

**Entry point:** A successful post (AC-1).

**Layout:** Non-blocking toast / inline confirmation on the Visit Tab; the picker closes and the new
row is highlighted briefly in the line-items table.

**Components:**

- Success toast naming the item + amount.
- Newly-added row momentarily highlighted in the table; running total ticks up.

**Copy / Labels:**

- Toast: **"<item> added — ₾<amount>."** (დაემატა — ₾<amount>.)

**Empty / error states:**

- N/A for the success path. Failures surface in the picker (see above), not here.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map journey J3. -->

```
J3 — Reception visit lifecycle (the spine), step: CHARGES ACCRUE

[Visit Tab (open)] ──click "Post café/retail charge"──► [Post café/retail picker]
        ▲                                                     │ pick active item + qty → Post
        │                                                     ▼
        │                                          (visit still open & item active?)
        │                                                     │
        │                              YES ──► new row added; Total ↑; [Charge posted toast]  (AC-1)
        │                                                     │
        │                              CLOSED (race) ──► reject "visit closed — use refund"   (EDGE-3, AC-4)
        │                              ITEM DEACTIVATED ─► reject "item no longer available"  (EDGE-4)
        │
   ┌────┴──────────────────────────────────────────────────────────────────────┐
   │  Event-driven (NO operator UI):                                            │
   │   scheduling.booking.done  ──► service line item appears on tab   (AC-2)   │
   │   childcare.custody.released ─► childcare line item appears       (AC-3)   │
   │   duplicate event ──► de-duped on source_ref, no second row       (EDGE-2) │
   │   no open visit for the event ──► not attached (tech-defined)     (EDGE-1) │
   └────────────────────────────────────────────────────────────────────────────┘
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. WCAG AA. -->

- **Live arrival of event-driven rows:** service/childcare line items can appear while the operator
  is looking at the tab (AC-2/AC-3). When a row arrives, animate it in subtly and announce via an
  `aria-live="polite"` region ("Childcare charge added — ₾<amount>.") so screen-reader users notice
  the total changed without a jarring focus jump.
- **Quantity reposting is legitimate:** posting the same café item twice (two coffees) is allowed —
  the picker does not warn about "duplicate" posts (EDGE-2 note: only event-driven charges de-dupe).
- **Keyboard navigation:** the picker traps focus; Tab cycles search → item list → qty → Post/Cancel;
  Esc cancels and returns focus to the **Post charge** button on the tab. Item list is arrow-navigable.
- **Loading state:** **Post charge** disables + spinner while in flight to prevent accidental double
  submit; on success the picker closes and focus returns to the tab with the new row announced.
- **WCAG AA:** type badges use text + a distinct shape/icon, not color alone (contrast ≥ 4.5:1).
  Amounts right-aligned and read as currency. Touch targets ≥ 44px for desk terminals.
- **Bilingual + currency:** Georgian + English labels; all amounts ₾ (GEL), VAT-inclusive, never a
  separate VAT line (§M+1).

## Open Questions

- **Q-1 (carried from spec Q-1):** Quantity field vs one `LINE_ITEMS` row per unit — schema choice
  for `/sdlc-tech`. The picker shows a Qty stepper; if tech chooses one-row-per-unit, the qty maps to
  N rows (UI unchanged for the operator).
- **Q-2 (carried from spec Q-2):** When an event (`booking.done`/`custody.released`) arrives with no
  open visit (EDGE-1), the reject/hold behavior is tech-defined — and whether reception sees any
  support-visible indicator for held charges is an open UX question.

## Decisions Log

- **UX-D1: Posting and viewing charges share the canonical Visit Tab.** Per app_map's Visit-Tab
  merge, this delta adds the populated line-items table + Post action to the shared surface rather
  than a new screen. Rationale: one tab, every charge type in one table (§1 spine; spec D-1).
- **UX-D2: Event-driven charges have no operator-facing post UI.** Service/childcare rows arrive
  automatically and just appear on the tab (spec D-2). UX only ensures they're announced and visually
  distinguished by type badge. Rejected: a manual post path for service/childcare — duplicates the
  producing services (spec D-2 rejected alternative).
- **UX-D3: Only active catalog items are pickable.** The picker lists `active = true` items only
  (AC-4, spec us_cafe_retail_catalog AC-4); deactivated items never appear, and a deactivate that
  races the open picker rejects on Post. Rationale: prevents posting a withdrawn SKU.
