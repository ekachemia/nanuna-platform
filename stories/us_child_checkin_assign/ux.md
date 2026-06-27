---
story_id: us_child_checkin_assign
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Check-in & assign a Nanuna (ratio-capped)

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

Reception console Childcare area (`/console/childcare/checkin`), role `reception_admin` or `nanuna` (staff).
This is the head of the J3 *Reception visit lifecycle* spine — it runs only against a mother's existing
open Visit (the "Open Visit" step of J3 must already have happened). Bilingual Georgian + English; WCAG AA.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### Child check-in

**Entry point:** From the **Visit Tab** ("Check in child" action, route `/console/visits/:visitId`) or
directly via **Childcare → Check-in** (`/console/childcare/checkin`) after the operator has located the
mother and her open visit on **Today / Arrivals**. The screen always resolves the mother's single open
Visit first (AC-1, EDGE-3).

**Layout:** Single console column. Top: mother identity banner (name + the open-visit id this check-in
will attach to). Middle: selectable list of that mother's present children. Bottom: sticky primary
"Check in" action bar showing the count selected.

**Components:**

- Mother / open-visit banner (read-only context: who, which open visit).
- Children multi-select list — one row per child of the mother. Each row: photo, name, DOB/age, and a
  small badge for safety flags (allergies / medical) so the operator sees them at check-in.
- A row is disabled with an "Already in care" badge if the child already has an `in_care` custody
  record (pre-empts AC-4 before submit).
- Per-child checkbox + a "Select all present" affordance.
- Sticky "Check in (N)" primary button; disabled until ≥1 child selected.
- Inline link to each child's care data (allergies/medical/special-needs/preferences) — read-only,
  surfaced because it drives safe care (supports AC-6's data on the downstream care card).

**Copy / Labels:**

- Title: "Check in children" / "ბავშვების მიღება".
- Banner: "Open visit for {mother name}" / "{mother name} — გახსნილი ვიზიტი".
- Button: "Check in (N)" / "მიღება (N)".
- Disabled-row badge: "Already in care" / "უკვე მოვლაშია".
- Helper under list: "A caregiver is assigned automatically." / "აღმზრდელი ენიჭება ავტომატურად."

**Empty / error states:**

- Mother has no present/active children → empty list: "No children on this profile to check in." with a
  link to add a child at the desk.
- **No open visit (EDGE-3):** the screen cannot proceed — full-screen notice "Open a visit first" /
  "ჯერ გახსენით ვიზიტი", with a button back to Today / Arrivals to open the visit. No check-in control shown.
- Child already in care (AC-4) → that row is non-selectable as above; if a stale selection is submitted,
  the server rejection surfaces as an inline "This child is already in care" toast and the row updates.

### Auto-assignment result

**Entry point:** Shown immediately after submitting "Check in (N)" — the system has auto-selected an
under-capacity Nanuna per child (AC-2). For a single child this may collapse straight into **In-care
confirmation**; for multiple children it itemizes per child.

**Layout:** Result list, one row per submitted child, each showing the outcome of its own assignment
(AC-5 — each child resolves independently, so some may succeed while others block).

**Components:**

- Per-child result row: child name → assigned Nanuna name + caregiver avatar, with a green success check.
- A blocked row (no under-capacity Nanuna for that child) renders with a warning state and a link to the
  **Ratio-cap / no-caregiver block** explanation.
- "Done" / "View visit tab" primary action returning to the Visit Tab.

**Copy / Labels:**

- Success row: "{child} → {Nanuna}" with subtext "Assigned · {check-in time}".
- Mixed-result header: "Some children couldn't be checked in" when ≥1 row blocked.
- Action: "View visit tab" / "ვიზიტის დათვალიერება".

**Empty / error states:**

- All submitted children blocked → the whole screen defers to the **Ratio-cap / no-caregiver block**.
- Partial: blocked rows clearly separated from assigned rows; the operator can retry the blocked ones later.

### Ratio-cap / no-caregiver block

**Entry point:** Reached when no `nanuna` is under the ratio cap of **2** at check-in time (AC-3,
EDGE-1 race loser, EDGE-4 none available). Can be a full screen (all blocked) or an inline panel from the
result list (some blocked).

**Layout:** Centered notice card with icon, explanation, and recovery actions. No custody record was
created (AC-3) — the copy must make clear nothing was charged or assigned.

**Components:**

- Warning icon + heading.
- Plain-language explanation that all caregivers are at the 1:2 cap.
- Actions: "Try again" (re-attempts assignment — useful right after a release frees a slot) and
  "Back to visit tab".

**Copy / Labels:**

- Heading: "No caregiver available" / "აღმზრდელი არ არის ხელმისაწვდომი".
- Body: "All caregivers are at the maximum of 2 children. Release a child or try again shortly." /
  "ყველა აღმზრდელს ჰყავს მაქსიმუმ 2 ბავშვი. გაათავისუფლეთ ბავშვი ან სცადეთ მოგვიანებით."
- Reassurance: "No child was checked in." / "ბავშვი არ მიღებულა."

**Empty / error states:** This screen *is* the error state for AC-3/EDGE-4; it never appears on success.

### In-care confirmation

**Entry point:** Terminal success screen after assignment — confirms the child(ren) are now `in_care`
with caregiver and time stamped (AC-1).

**Layout:** Confirmation card per child: child name, assigned Nanuna, and `check_in_at` time.

**Components:**

- Success header with count.
- Per-child summary line: child · Nanuna · check-in time.
- "Done" → returns to Visit Tab; the childcare meter is now running (cross-ref us_childcare_metering —
  metering itself happens at release, not here).

**Copy / Labels:**

- Heading: "Checked in" / "მიღებულია".
- Line: "{child} is in care with {Nanuna} since {time}." / "{child} მოვლაშია {Nanuna}-თან {time}-დან."

**Empty / error states:** none — this is a terminal success.

---

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

Cross-ref **app_map Journey J3 — Reception visit lifecycle** (check-in / auto-assign step).

```
[Today / Arrivals] --open visit--> [Visit Tab]
        |                               |
        |  (J3 spine)                   | "Check in child"
        v                               v
                              [Child check-in]
                                      |
                  select present child(ren) + "Check in (N)"
                                      |
              +-----------------------+------------------------+
              | EDGE-3 no open visit  | AC-4 child in care     | happy path
              v                       v                        v
   [ "Open a visit first" ]   [inline "already in care"]  auto-assign per child (AC-2)
        back to Arrivals          stays on check-in              |
                                                  +--------------+--------------+
                                                  | under-cap Nanuna found      | none under cap (AC-3)
                                                  v                             v
                                       [Auto-assignment result]   [Ratio-cap / no-caregiver block]
                                                  |                  "Try again" -> re-attempt
                                                  v                  "Back to visit tab"
                                        [In-care confirmation] --Done--> [Visit Tab]
                                       (meter running; release later -> J3 release step)
```

Error branches:
- **EDGE-1 ratio-cap race:** two simultaneous check-ins compete for one slot; DB enforces the cap, the
  loser is re-routed to another under-cap Nanuna or lands on the **Ratio-cap block** — UI shows whichever
  outcome the server returns; no partial/orphaned in-care row is ever shown.
- **EDGE-2 double check-in of same child:** loser surfaces the inline "already in care" state on the
  check-in screen; no duplicate confirmation.

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **Keyboard nav:** child list is fully keyboard-operable — arrow/Tab between rows, Space toggles the row
  checkbox, Enter on the sticky button submits. Disabled "already in care" rows are skipped in the tab order
  but remain readable to screen readers with their badge announced.
- **Loading states:** "Check in (N)" enters a busy state (spinner + disabled) during submit so a double
  click cannot fire two check-ins (defense-in-depth for EDGE-2; the DB guard is authoritative). Assignment
  result rows fade in as each child resolves.
- **WCAG AA:** all status colour (success green, blocked amber) is paired with an icon + text label, never
  colour alone. Safety badges (allergy/medical) use icon + text. Contrast ≥ 4.5:1. Focus rings visible on
  all controls. The "No caregiver available" and "Open a visit first" notices use `role="alert"` so they
  are announced immediately.
- **Bilingual:** every label has a Georgian + English pairing; layout must tolerate Georgian's longer
  strings (no fixed-width buttons that truncate).
- **Safety-first:** allergy/medical flags are visible at the point of selection, not buried — an operator
  should see a critical allergy before checking the child in.

## Open Questions

<!-- carry spec OQs -->

- **Q-1 (from spec): Ratio-cap configurability.** v1 ships cap = 2; where the configurable value lives is
  deferred to tech. UI assumes "2" only in copy — if made configurable, the block-notice copy must read
  the value rather than hardcode it.
- **Q-2 (from spec): Auto-assignment tie-breaking.** When several Nanunas are under cap, which one is shown
  on the result screen depends on the tech selection rule (fewest children / round-robin / longest-idle);
  UX only displays whichever the server returns.
- **Q-3 (UX): Single-child fast path.** Whether a single-child check-in collapses the Auto-assignment
  result directly into In-care confirmation (skipping the itemized list) — proposed yes; confirm in tech.

## Decisions Log

- **DL-1:** Surface allergy/medical safety badges *at check-in selection*, not only on the downstream care
  card. Rationale: the operator picks who goes into care; safety-critical flags must be visible at that
  moment. Aligns with AC-6 / §4 sensitive data being care-relevant.
- **DL-2:** Each submitted child gets its own result row (assigned vs blocked), per AC-5 independent
  records — a partial block does not fail the whole batch.
- **DL-3:** The "No caregiver available" block explicitly states "No child was checked in" to match AC-3
  (no custody row created) and avoid the operator assuming a partial/charged state.
- **DL-4:** Busy-state on the submit button is UX defense-in-depth for the EDGE-1/EDGE-2 races; the
  authoritative guarantee remains the DB-level guard specified in the spec (not relied on in UI).
