---
story_id: us_childcare_metering
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Meter childcare into a charge

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

This story is **largely headless** — metering runs as a system process on release (cross-ref
us_child_release; J3 *Reception visit lifecycle* metering step). It has **no operator screen of its own**.
Its only two UI surfaces are both *rendered by billing*, not by childcare: (1) the resulting `childcare`
line item on the **Visit Tab**, and (2) the **close-blocked notice** when a child is still `in_care`.
This delta specifies only how those two surfaces present the childcare facts; the screens themselves are
owned by the billing stories (us_close_visit / Visit Tab). Reception console, role `reception_admin`.
Bilingual Georgian + English; WCAG AA.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### (System / non-UI) — Metering process

**Entry point:** Triggered by `childcare.custody.released` when `check_out_at` is stamped (AC-1). No
screen, no operator interaction, no button. Computes `metered_minutes` / `billed_gel` exactly once
(idempotent, EDGE-1) and emits the childcare line item that billing posts (AC-3).

**Layout / Components / Copy:** none — headless. The *effect* of this process is visible only via the two
billing-rendered surfaces below.

**Empty / error states:**

- **EDGE-4 missing/non-monotonic timestamps:** metering produces *no* charge and surfaces the condition
  via audit only (data-integrity guard) — there is no operator UI for this in v1; it must never silently
  create a zero/negative line item. (If a support-visible surface is wanted, it's a future concern — see Q-3.)

### Visit Tab — childcare line item

**Entry point:** Appears on the existing **Visit Tab** (`/console/visits/:visitId`, owned by billing)
once a child is released and metering completes (AC-3). One line item per released child (AC-4). This
delta defines only the *content/format* of that line; the Visit Tab screen is owned by billing.

**Layout:** A standard line-item row in the Visit Tab's line-item list — same row anatomy as café/retail
items, distinguished by a "Childcare" type tag.

**Components:**

- Line-item row: type tag "Childcare", a human-readable `description`, and `amount_gel` (VAT-inclusive,
  GEL, §M+1).
- Description should be legible to the mother at settlement: child name + metered duration (e.g.
  "Childcare — {child}, 1h30m"). Rounded `metered_minutes`, not raw elapsed time, so the printed time
  matches what was billed (AC-2 round-up shown transparently).
- One row **per child** (AC-4) — two children for one hour = two rows, each a child-hour.
- Like other line items, it's subject to the Visit Tab's existing void affordance (owned by
  us_void_line_item) — not added here.

**Copy / Labels:**

- Type tag: "Childcare" / "ბავშვის მოვლა".
- Description pattern: "Childcare — {child}, {rounded duration}" /
  "ბავშვის მოვლა — {child}, {rounded duration}".
- Amount: VAT-inclusive GEL, formatted per the app's currency convention.

**Empty / error states:**

- No childcare on the visit → simply no childcare rows (the Visit Tab's normal empty/other-items state;
  nothing childcare-specific).
- Sub-minimum duration (EDGE-2) → row still shows the **30-minute minimum** as the billed duration, never
  "0m" — the printed duration equals the billed (rounded) time, so the mother sees a consistent figure.

### Close-blocked notice

**Entry point:** Shown on the **Visit Tab** when `reception_admin` attempts **Close visit** while any
`CUSTODY_RECORDS` row on the visit is still `in_care` (AC-5). The close-enforcement screen is owned by
billing (us_close_visit); this delta specifies the childcare-side facts the notice must convey. Listed in
app_map as the shared "Children-still-in-care blocker".

**Layout:** Modal/inline blocker presented when Close is pressed — prevents finalize+settle until every
child is released.

**Components:**

- Blocking heading + explanation that close can't proceed while children are in care.
- List of the still-`in_care` children on this visit (name + assigned Nanuna), each with a direct
  "Release" action linking to the **Pickup / release** screen (us_child_release) — turning the blocker
  into a recovery path.
- "Close visit" remains disabled until the list is empty.

**Copy / Labels:**

- Heading: "Can't close — children still in care" / "ვერ დაიხურება — ბავშვები ჯერ მოვლაში არიან".
- Body: "Release all children before closing the visit so childcare time is billed." /
  "ვიზიტის დახურვამდე გაათავისუფლეთ ყველა ბავშვი, რომ მოვლის დრო დაითვალოს."
- Per-child action: "Release {child}" / "გაათავისუფლე {child}".

**Empty / error states:** when no child is `in_care`, this notice never appears and Close proceeds
normally (billing's settlement flow).

---

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

Cross-ref **app_map Journey J3 — Reception visit lifecycle** ([metering → childcare line item] and
[close blocked if any child still in care] branches). Metering is headless — it sits *between* release and
the Visit Tab, with no screen of its own.

```
[us_child_release: release child] --check_out_at stamped--> ( childcare.custody.released )
                                                                    |
                                                        (HEADLESS) metering process
                                                        compute metered_minutes/billed_gel
                                                        exactly once (AC-1, EDGE-1)
                                                                    |
                              +-------------------------------------+--------------------+
                              | valid timestamps                    | EDGE-4 missing/bad |
                              v                                     v
              billing creates childcare LINE_ITEM        no charge; audited only
                              |                            (no operator screen)
                              v
          [Visit Tab — childcare line item]  (one row per child, AC-4)
                              |
        reception presses "Close visit" (us_close_visit, billing)
                              |
            any child still in_care on this visit? (AC-5)
                              |
              +---------------+----------------+
              | yes                            | no
              v                                v
   [Close-blocked notice]            close proceeds -> settlement (J3 close step)
   list in_care children +
   "Release {child}" --> [us_child_release: Pickup / release]
              (release -> meter -> line item -> retry close)
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **No standalone interaction:** metering itself is non-interactive. The only interactive surface this
  story shapes is the close-blocked notice (recovery via per-child "Release" links) and the read-only
  childcare line item.
- **Loading states:** after a release, the childcare line item should appear on the Visit Tab without a
  manual refresh (or via the Tab's normal refresh) — the operator should see the charge land; a brief
  highlight on the new row helps confirm metering completed. (Render mechanism owned by billing.)
- **Keyboard nav (close-blocked notice):** the blocker is a focusable dialog; each "Release {child}"
  action is keyboard-reachable; focus moves into the dialog on open and returns to the Close button on
  close, per standard modal a11y.
- **WCAG AA:** the blocker uses `role="alertdialog"`; the reason is text, not colour/icon alone. The
  childcare line item's type tag uses text ("Childcare"), not colour alone, to distinguish it from
  café/retail. Contrast ≥ 4.5:1. The billed duration on the line item is the **rounded** figure so the
  printed and charged amounts agree — no confusing mismatch for the reader.
- **Bilingual:** Georgian + English for the type tag, description pattern, and the close-blocked notice;
  currency and duration formatting localized; layout tolerates longer Georgian strings.

## Open Questions

<!-- carry spec OQs -->

- **Q-1 (from spec): Childcare hourly rate.** The per-child hourly rate is an OPEN priced value (§M+1,
  human-owned); metering reads it once set. UX impact: the line-item amount simply reflects whatever rate
  is configured — no UI shows or edits the rate here.
- **Q-2 (from spec): Metering at release vs at visit close.** v1 meters **at release**; whether a fallback
  metering pass runs at close is deferred to tech. UX assumes the line item exists by the time close is
  attempted (the close-block on `in_care` children guarantees release-then-meter happens first).
- **Q-3 (UX): Surfacing EDGE-4 data-integrity failures.** Missing/non-monotonic timestamps produce no
  charge and audit-only today. Whether reception needs a visible "childcare time couldn't be billed"
  indicator on the visit (so it isn't silently dropped) is an open product/support question — flagged so a
  silent failure isn't missed.
- **Q-4 (UX): Line-item description detail.** Exact description format (child name + rounded duration
  proposed) and whether to also show the check-in/out window — confirm in tech with billing (line-item
  rendering owner).

## Decisions Log

- **DL-1:** This story ships **no screen of its own** — metering is headless. Its UI footprint is limited
  to the format of the billing-owned childcare line item and the childcare facts on the billing-owned
  close-blocked notice. This keeps ownership clean (billing owns the Visit Tab / line items / close per
  spec D-3/D-4 and OOS-3/OOS-4).
- **DL-2:** The line item displays the **rounded** billed duration (e.g. "1h30m"), not raw elapsed time,
  so the printed duration matches the charged amount (AC-2) and the mother sees one consistent figure at
  settlement.
- **DL-3:** One line-item row **per child** (AC-4) rather than an aggregated childcare total — matches the
  per-child metering model and makes a two-child visit legible ("two child-hours = two rows").
- **DL-4:** The close-blocked notice doubles as a **recovery path**: it lists the still-in-care children
  with direct "Release" links into us_child_release, rather than just stating the block — turning a dead
  end into the next action (AC-5 / §10).
- **DL-5:** EDGE-4 (bad timestamps) is **audit-only with no charge** in v1 UI per the spec's data-integrity
  guard; a visible operator indicator is deferred (Q-3) rather than inventing a surface the spec doesn't
  mandate.
