---
story_id: us_open_visit
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Open the single visit on arrival

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!--
This story's delta lands on the canonical **Visit Tab** screen (app_map ★, Screen Catalog →
"Visit Tab (canonical)", route /console/visits/:visitId) and its upstream entry, Today / Arrivals
(/console/today). Per the app_map merge, this story does NOT define a new Visit Tab — it describes
only the OPEN action that brings the operator onto the shared Visit Tab, plus the two notices unique
to opening (already-open reuse). Journey: J3 — Reception visit lifecycle (the spine, §1), step 2.
-->

## Screen Inventory

### Today's arrivals / open-visit action

> app_map screen: **Today / Arrivals** (route `/console/today`). The launch point for J3.

**Entry point:** `reception_admin` lands here on login to `/console` (default console home) or via the
console nav "Today / Arrivals". This is where the operator finds the arriving mother and opens her
visit. (How the mother is located — booking, phone, name search — is spec Q-2, an open UX question;
see Open Questions.)

**Layout:** Console shell (left nav, top bar showing operator name + role). Main region: a search /
find-mother bar at the top, then a list of arriving / expected mothers for today. Each row = mother
identity + a primary **Open visit** action.

**Components:**

- Find-mother search field (search-as-you-type over name / phone / today's bookings).
- Arrivals list — one row per mother: name, optional booking time, and an **Open visit** button.
- Per-row state chip: "No open visit" (default) vs "Open visit" (mother already has a live tab — AC-2).
- `Open visit` primary button per row.
- Loading state on the row while the open request is in flight (button → spinner, row disabled).

**Copy / Labels:**

- Page title: **Today / Arrivals** (Georgian: დღევანდელი მისვლები).
- Primary action: **Open visit** (ვიზიტის გახსნა).
- Row hint when a tab is already live: **Open tab — view** (ღია ანგარიში — ნახვა).
- Search placeholder: **Find a mother by name, phone, or booking** (მოძებნე დედა სახელით, ტელეფონით ან ჯავშნით).

**Empty / error states:**

- Empty arrivals: "No arrivals yet today." with the find-mother search still available so reception
  can open a visit for any valid mother (a visit does not require a booking — §6).
- Unknown / non-mother target (EDGE-3, AC-4): inline error on the action — **"Unknown mother — this
  person is not a registered mother."** No visit is created; the operator stays on Today / Arrivals.
- Not authorized (AC-4): a `mother`/`nanuna` who reaches this surface gets the cross-cutting
  **Forbidden / not-authorized** screen (`/403`, from us_role_access_control). Reception does not see
  an open-visit action they cannot use.

### Visit Tab (canonical) — OPEN delta only

> app_map screen: **Visit Tab (canonical)** ★ (route `/console/visits/:visitId`). Shared surface for
> us_open_visit / us_post_charges / us_void_line_item / us_close_visit. This story owns only the
> **freshly-opened (empty) state** and the landing transition onto it. Posting, voiding, and closing
> are described in their own stories' ux.md deltas.

**Entry point:** Reached by the **Open visit** action on Today / Arrivals (AC-1: new visit) or by the
reuse path (AC-2: an open visit already existed). Both land the operator on the same Visit Tab at
`/console/visits/:visitId`.

**Layout:** Console shell. Header band: mother identity, visit status pill (**Open**), `opened_at`
time, and the operating reception_admin (`opened_by`). Body: the line-items table (empty at open).
Footer / action bar reserved for the later actions (Post charge, Close) contributed by sibling
stories — at open they are present but the tab itself is empty.

**Components (open-state only):**

- Visit header: mother name, **Open** status pill, opened-at timestamp, opened-by operator.
- Running total display: **Total: ₾0.00** (GEL, VAT-inclusive — §M+1; total is 0 at open, AC / EDGE-4).
- Empty line-items table with column headers (Item · Type · Amount) and an empty-state row.

**Copy / Labels:**

- Status pill: **Open** (ღია).
- Running total: **Total (VAT incl.)** / **ჯამი (დღგ-ის ჩათვლით)** — **₾0.00** at open.
- Empty tab message: **"No charges yet. Services, childcare, café and retail will appear here as they
  accrue."** (ჯერ არცერთი დარიცხვა.)

**Empty / error states:**

- Empty tab at open is the normal state (AC-1, EDGE-4) — not an error; show the friendly empty message.
- Currency is always GEL (₾), VAT-inclusive; never show a separate VAT line (§M+1).

### Already-open notice

> app_map screen: **Already-open notice** ([us_open_visit]). The neutral reuse confirmation (AC-2).

**Entry point:** Shown when reception triggers **Open visit** for a mother who already has a
`status = open` visit (AC-2, EDGE-1 the concurrent race). The system reuses the existing visit rather
than creating a second one.

**Layout:** A non-blocking inline banner / toast at the top of the Visit Tab the operator just landed
on — not a separate full screen. The operator ends up on the existing open tab regardless.

**Components:**

- Info banner (neutral, not error styling) with a brief message and dismiss.
- The underlying Visit Tab shows the existing tab's real contents (not empty if charges already accrued).

**Copy / Labels:**

- Banner: **"This mother already has an open visit — showing her existing tab."**
  (ამ დედას უკვე აქვს ღია ვიზიტი — ნაჩვენებია არსებული ანგარიში.)

**Empty / error states:**

- This is a benign reuse, never an error (D-3: re-open is an idempotent no-op). No spurious
  "visit.opened" event is implied to the user (AC-2). Banner auto-dismisses or is dismissible.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map journey J3 (Reception visit lifecycle). -->

```
J3 — Reception visit lifecycle (the spine), step: OPEN

[Today / Arrivals]
   find mother → click "Open visit"
        │
        ▼
   (mother valid & no open visit?)
        │
   YES ─┴───────────────► [Visit Tab (canonical)] status=Open, Total ₾0.00, empty tab   (AC-1)
        │                        │
        │                        └──► continues into J3: Post charges → Close visit (sibling stories)
        │
   ALREADY OPEN ──────────► [Visit Tab] + [Already-open notice banner] "showing existing tab" (AC-2)
        │                        (concurrent double-open: both land here, one row only — EDGE-1)
        │
   UNKNOWN / NON-MOTHER ──► inline error "Unknown mother" on Today / Arrivals; no visit (EDGE-3, AC-4)
        │
   NOT reception_admin ───► [Forbidden / not-authorized /403]  (AC-4, cross-cutting)
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. WCAG AA. -->

- **Single-action guard:** the **Open visit** button disables and shows a spinner on click so a
  double-click cannot fire two opens (defense-in-depth over the DB partial-unique constraint, AC-3/
  EDGE-1). The race is still safe at the DB; the UI just avoids a confusing double-submit.
- **Keyboard navigation:** Today / Arrivals is fully keyboard-operable — Tab to the search field,
  type to filter, arrow / Tab through rows, Enter on a focused row's **Open visit** action. Focus
  moves to the Visit Tab header (status pill region) after a successful open so screen-reader users
  land in the new context.
- **Loading state:** while opening, the row is `aria-busy="true"`; on success, announce via an
  `aria-live="polite"` region ("Visit opened for <mother>.") or the reuse banner ("Existing open
  visit shown.").
- **WCAG AA:** the **Open** status pill conveys state with text + shape, not color alone (contrast
  ≥ 4.5:1). The already-open banner uses an info icon + text, not color alone. All actionable rows
  meet the 44px touch target (desk staff may use touch terminals).
- **Bilingual:** all labels render in Georgian and English per the app's locale; currency always ₾
  (GEL) with VAT-inclusive amounts (§M+1). Number/locale formatting follows the active locale.

## Open Questions

- **Q-1 (carried from spec Q-2):** How reception identifies the arriving mother at the desk — booking
  lookup, phone, or name search — drives the Today / Arrivals find-mother UX. This delta assumes a
  combined search-as-you-type; confirm the canonical lookup keys.
- **Q-2 (carried from spec Q-1):** Whether `VISITS.total_gel` is `0` or `NULL` before close is a
  schema detail (`/sdlc-tech`); the UI displays **₾0.00** at open regardless.
- **Q-3:** Exact reuse-notice treatment — inline banner on the landed tab (assumed here) vs a
  momentary toast. Confirm with design; both keep the operator on the existing tab.

## Decisions Log

- **UX-D1: One canonical Visit Tab, opened-state delta only.** Per app_map's merge of the four
  Visit-Tab stories, this ux.md describes only the OPEN action and the freshly-opened empty tab — it
  does not redefine the Visit Tab. Rationale: a single shared surface keeps reception's mental model
  of "one tab per arrival" intact (§1 spine). Rejected: a separate "open visit" screen distinct from
  the tab — would fragment the spine.
- **UX-D2: Reuse is a neutral banner, never an error.** Mirrors spec D-3 (idempotent re-open). The
  operator always lands on the live tab; the already-open notice is informational. Rejected: an error
  dialog on second open — punishes a benign double-click (spec D-3 rejected alternative).
- **UX-D3: Client double-submit guard complements the DB constraint.** The button disables on click;
  the authoritative single-open guarantee remains the partial-unique constraint (spec AC-3, D-2). UI
  guard is UX-only, not the correctness boundary.
