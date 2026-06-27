---
story_id: us_cafe_retail_catalog
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Manage café & retail catalog

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!--
This story is an admin/catalog surface, NOT the Visit Tab. app_map screens:
"Café/retail catalog list", "Café/retail item create/edit", "Café/retail deactivate confirmation"
under Reception/Admin console → Catalog → Café & Retail items (route /console/catalog/cafe-retail).
It is consumed by us_post_charges (the picker shows only active items here). It does not appear in a
single journey lane on its own; it feeds J3's "Post café/retail charges" step.
-->

## Screen Inventory

### Catalog list

> app_map screen: **Café/retail catalog list** ([us_cafe_retail_catalog], route
> `/console/catalog/cafe-retail`).

**Entry point:** `reception_admin` navigates console → Catalog → **Café & Retail items**. Only
`reception_admin` may manage the catalog (AC-4).

**Layout:** Console shell (left nav with Catalog → Services / Providers & Rooms / Café & Retail items).
Main region: a table of catalog items with an active/inactive filter and a **New item** action.

**Components:**

- Items table. Columns: **Name**, **Kind** badge (Café / Retail), **Price (₾)**, **Active** state, and
  per-row **Edit** + activate/deactivate actions.
- Active filter toggle: **Active only** vs **All** (deactivated items are hidden from the post-charge
  picker but visible here for reactivation — EDGE-2).
- **New item** primary action.

**Copy / Labels:**

- Page title: **Café & Retail items** (კაფე და საცალო ნივთები).
- Action: **New item** (ახალი ნივთი).
- Kind badges: **Café** (კაფე) · **Retail** (საცალო).
- Price column: **Price (₾, VAT incl.)** / **ფასი (₾, დღგ-ის ჩათვლით)**.
- State chips: **Active** (აქტიური) · **Inactive** (არააქტიური).

**Empty / error states:**

- Empty catalog: **"No café or retail items yet. Add one to start posting charges."** with the
  **New item** action — until items exist, the post-charge picker (us_post_charges) has nothing.
- Not authorized (AC-4): a non-`reception_admin` reaching this route gets the cross-cutting
  **Forbidden / not-authorized** screen (`/403`).

### Catalog item create/edit

> app_map screen: **Café/retail item create/edit** ([us_cafe_retail_catalog]).

**Entry point:** **New item** (create — AC-1) or **Edit** on a row (edit — AC-2).

**Layout:** A form panel / page. Fields for kind, name, price, active. Save / Cancel actions.

**Components:**

- **Kind** selector — `cafe` / `retail` (required; one of `{cafe, retail}` — AC-1, EDGE-4).
- **Name** text field (required, non-blank — EDGE-4).
- **Price (₾)** numeric field (required, positive; GEL, VAT-inclusive — AC-1, §M+1, EDGE-4).
- **Active** toggle (defaults `true` on create — AC-1).
- **Save** primary; **Cancel** secondary.

**Copy / Labels:**

- Create title: **New café / retail item** (ახალი კაფე / საცალო ნივთი); Edit title: **Edit item** (ნივთის რედაქტირება).
- Field labels: **Kind** (ტიპი) · **Name** (დასახელება) · **Price (₾, VAT incl.)** (ფასი) · **Active** (აქტიური).
- Save: **Save item** (შენახვა).
- Edit-price helper (AC-2, EDGE-3): **"New price applies to future charges only — already-posted
  charges keep their original amount."**

**Empty / error states:**

- Invalid data (EDGE-4, AC-1): inline validation — non-positive or empty price → **"Enter a price
  greater than 0."**; blank name → **"Name is required."**; missing kind → **"Choose café or
  retail."** No row created/updated until valid.

### Deactivate confirmation

> app_map screen: **Café/retail deactivate confirmation** ([us_cafe_retail_catalog]).

**Entry point:** Operator clicks **Deactivate** on an active item's row (AC-3).

**Layout:** A confirm dialog explaining that deactivation hides the item from posting but keeps it for
historical charges (never a hard delete — D-2, EDGE-1).

**Components:**

- Confirm dialog naming the item.
- Explanatory copy that referenced items are preserved, not deleted.
- **Deactivate** confirm; **Cancel** secondary. (Reactivation is the inverse action on an inactive
  row — EDGE-2; no separate confirmation needed.)

**Copy / Labels:**

- Title: **Deactivate this item?** (დავაარქივოთ/გავთიშოთ ეს ნივთი?)
- Body: **"It will no longer appear when posting charges. Past charges that used it are kept — it is
  not deleted."**
- Confirm: **Deactivate** (გათიშვა); reactivation action elsewhere: **Reactivate** (გააქტიურება).

**Empty / error states:**

- Deactivation never fails on referential grounds (it's a soft mark — AC-3, D-2). After deactivation
  the item drops out of the post-charge picker (us_post_charges AC-4) but stays visible in the **All**
  filter here for reactivation (EDGE-2).

---

## Flow Diagram

<!-- ASCII happy path + error branches. Feeds app_map journey J3 (post café/retail charges). -->

```
Catalog management (Reception/Admin console → Catalog → Café & Retail items)

[Catalog list] ──"New item"──► [Item create/edit form] ──Save──► (valid kind+name+price>0?)
      │   ▲                                                              │
      │   │                                              YES ──► row created, Active=true ──► back to list (AC-1)
      │   │                                              INVALID ──► inline errors; no row              (EDGE-4)
      │   │
      │   ├──"Edit" row──► [Item create/edit form] ──Save──► price/name updated; future-only pricing   (AC-2, EDGE-3)
      │   │
      │   ├──"Deactivate" row──► [Deactivate confirmation] ──confirm──► active=false; dropped from picker (AC-3)
      │   │                                                             (referenced rows preserved, not deleted) (EDGE-1)
      │   │
      │   └──"Reactivate" row──► active=true; reappears in picker                                       (EDGE-2)
      │
      └────────────► feeds ──► us_post_charges picker shows ONLY active items ──► J3 charges step (AC-4)

   non-reception_admin ──► [Forbidden / not-authorized /403]                                            (AC-4)
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. WCAG AA. -->

- **Save is validation-gated:** the **Save** button stays disabled (or blocks on submit with inline
  errors) until kind, non-blank name, and a positive price are present (AC-1, EDGE-4); the server
  re-validates.
- **Non-retroactive pricing is made explicit:** the edit form surfaces the "future charges only"
  helper so operators understand a price change won't alter posted tabs (AC-2, EDGE-3, spec D-3).
- **Deactivate, not delete, is reassuring:** the confirm copy states past charges are kept, matching
  the soft-deactivate decision (D-2) so operators don't fear breaking receipts.
- **Keyboard navigation:** the list is fully keyboard-operable (Tab through rows, Enter on Edit /
  Deactivate); the form tabs through Kind → Name → Price → Active → Save/Cancel; the deactivate dialog
  traps focus, opens on Cancel, Esc cancels.
- **WCAG AA:** Active/Inactive and Kind are shown by text + chip shape, not color alone (contrast
  ≥ 4.5:1). Price field uses a numeric input with an accessible label and inline error association
  (`aria-describedby`). Touch targets ≥ 44px for desk terminals.
- **Bilingual + currency:** Georgian + English labels; price is ₾ (GEL), VAT-inclusive, never a
  separate VAT line (§M+1, OOS-4).

## Open Questions

- **Q-1 (carried from spec Q-1):** Catalog categorization beyond `kind` (sub-categories / SKU codes
  vs flat name + price) — UX/data-model refinement for `/sdlc-ux` + `/sdlc-tech`. This delta uses flat
  name + price + kind; sub-categories would add a grouping column to the list.
- **Q-2 (carried from spec Q-2):** Bulk price updates (e.g. seasonal menu) are out of v1 scope; if
  added, they'd extend the list with a multi-select + bulk-edit action.

## Decisions Log

- **UX-D1: This is a Catalog admin surface, distinct from the Visit Tab.** Unlike the four
  Visit-Tab stories, the catalog is managed under console → Catalog → Café & Retail items. Rationale:
  it's a maintained price list consumed by posting, not part of a live tab (spec context, §9).
- **UX-D2: Deactivate is a confirmed soft action; reactivate is a plain inverse.** Deactivation gets a
  reassuring confirmation (preserves history — D-2); reactivation is low-risk and needs no
  confirmation (EDGE-2). Rationale: friction where it matters (removing from the picker), none where
  it doesn't.
- **UX-D3: The active filter governs picker parity.** The list's **Active only** view mirrors what the
  post-charge picker shows; the **All** view exposes inactive items only for reactivation (AC-4,
  EDGE-2). Rationale: keeps "what's postable" obvious to the operator.
