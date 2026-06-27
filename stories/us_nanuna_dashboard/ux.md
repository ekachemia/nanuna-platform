---
story_id: us_nanuna_dashboard
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Caregiver dashboard

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

This is the **separate Nanuna caregiver app** (`/caregiver`, role `nanuna`) — *not* the reception console.
It is the whole of app_map **Journey J5 — Nanuna care**: Log in → dashboard (assigned `in_care`) → child
care card → log activity, with an empty state when none are in care. The defining constraint is
**sensitivity + scope**: a Nanuna sees only her own assigned children's safety-critical data and **no
billing whatsoever** (AC-3, AC-5; §3/§4). Bilingual Georgian + English; WCAG AA. Designed for a phone/tablet
the caregiver carries.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### Nanuna dashboard

**Entry point:** Default landing route `/caregiver` after a `nanuna` logs in (J5 start). The list is
scoped server-side to her session id — never client input (AC-1, AC-3, EDGE-3).

**Layout:** Mobile-first single column: a list of her currently assigned `in_care` children as cards.
Minimal chrome — caregiver context only; deliberately **no** nav to bookings, visits, payments, or any
billing area (AC-5).

**Components:**

- Per-child card: photo, name, age, time in care (since `check_in_at`), and **prominent safety badges**
  for allergies / medical / special-needs so a critical flag is visible at a glance without opening the card.
- Tapping a card opens the **Child care card**.
- A header with her own name/role only — no money, no other caregivers' children.
- (No check-in / release controls here — those are reception/console actions, OOS-1/OOS-2.)

**Copy / Labels:**

- Title: "My children in care" / "ჩემი მოვლაში მყოფი ბავშვები".
- Card subtext: "In care since {time}" / "მოვლაშია {time}-დან".
- Safety badge labels: "Allergy" / "ალერგია", "Medical" / "სამედიცინო", "Special needs" / "სპეციალური საჭიროება".

**Empty / error states:**

- **EDGE-1 none assigned:** clean **Empty state** screen (below), not an error and never a fallback to
  other caregivers' children.
- **EDGE-2 child released mid-session:** on refresh, a released child drops off the list; her access to its
  data ends with the assignment.
- Load failure → a simple retry state scoped to the caregiver; never shows another Nanuna's data.

### Child care card

**Entry point:** Tapping a child card on the dashboard (`/caregiver/child/:childId`). Server re-checks the
child is currently `in_care` **and** assigned to this Nanuna before returning anything (AC-3, EDGE-3 IDOR
guard) — a guessed/direct id for a non-assigned child is denied.

**Layout:** Read-only detail screen, safety-data first. Sections: identity header, then
allergies / medical notes / special needs / preferences, then the **Log activity** entry point.

**Components:**

- Child identity header: photo, name, age, time in care.
- **Safety-critical sections** (read-only, AC-2): `allergies`, `medical_notes`, `special_needs`,
  `preferences` — each clearly labelled; allergies/medical visually emphasized as safety-critical.
- "Log activity" button → **Log care activity**.
- Strictly **read-only** over CHILDREN (OOS-3 — no editing of profile data); **no** billing/visit data
  anywhere on this screen (AC-5).

**Copy / Labels:**

- Section headings: "Allergies" / "ალერგია", "Medical notes" / "სამედიცინო ჩანაწერები",
  "Special needs" / "სპეციალური საჭიროებები", "Preferences" / "პრეფერენციები".
- Empty-section text per field (e.g. "No allergies recorded" / "ალერგია არ არის მითითებული") so a blank
  field reads as "none recorded", not as missing data the caregiver should worry about.
- Action: "Log activity" / "აქტივობის ჩაწერა".

**Empty / error states:**

- **EDGE-3 IDOR / non-assigned child:** access denied → routes to the cross-cutting
  **Forbidden / not-authorized** screen (app_map cross-cutting, `/403`); no child data is rendered.
- **EDGE-2 released mid-view:** if the child is released while the card is open, the next action/refresh
  denies access and returns her to the dashboard with a neutral "this child is no longer in your care" note.
- A field with no data shows the per-field "none recorded" text (above), not a blank.

### Log care activity

**Entry point:** "Log activity" from the Child care card. Available only while the child is `in_care` and
assigned to her (AC-4).

**Layout:** Lightweight entry form (v1 is intentionally simple, D-3): a single note field + save. Below,
optionally, a short reverse-chronological list of her prior entries for this child for context.

**Components:**

- Note text field (free text; simple, no structured categories in v1 — Q-1).
- "Save" primary action → records an entry against the child, her id, and a timestamp; auditable (AC-4,
  §M+2).
- Optional recent-entries list (read-only) for the same child.

**Copy / Labels:**

- Title: "Log activity" / "აქტივობის ჩაწერა".
- Field placeholder: "Add a note (e.g. fed, napped, played)" /
  "დაამატეთ ჩანაწერი (მაგ. ჭამა, ძილი, თამაში)".
- Action: "Save" / "შენახვა".
- Confirmation: "Activity saved" / "ჩანაწერი შენახულია".

**Empty / error states:**

- Empty note + Save → inline validation "Add a note before saving" (no empty entries).
- Child released before save → save is refused with "this child is no longer in your care"; she's returned
  to the dashboard (consistent with EDGE-2 scope-ends-with-assignment).
- No prior entries → recent-entries list shows a quiet "No activity logged yet" rather than empty space.

### Empty state

**Entry point:** The dashboard renders this when the Nanuna has zero `in_care` assignments (EDGE-1).

**Layout:** Centered friendly empty state — illustration/icon + message. No data, no error tone.

**Components:**

- Icon + heading + supportive line; nothing actionable beyond waiting for an assignment (check-in is a
  reception action — she can't self-assign).

**Copy / Labels:**

- Heading: "No children in your care right now" / "ამჟამად ბავშვები არ გყავთ მოვლაში".
- Body: "When a child is checked in and assigned to you, they'll appear here." /
  "როცა ბავშვს მიიღებენ და თქვენ მოგანდობენ, ის აქ გამოჩნდება."

**Empty / error states:** this screen *is* the empty state; distinct from an error/retry state, which is
worded as a problem with retry.

---

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

Cross-ref **app_map Journey J5 — Nanuna care**. This is a self-contained app area; check-in/release that
populate it happen in the reception console (J3), not here.

```
[Log in (role: nanuna)] --> /caregiver
                               |
                  assigned in_care children? (scoped to session id, AC-1/AC-3)
                               |
              +----------------+-----------------+
              | yes                              | none (EDGE-1)
              v                                  v
     [Nanuna dashboard]                   [Empty state]
     (cards + safety badges)              "no children right now"
              |
        tap a child card
              |
        server re-check: in_care AND assigned to me? (AC-3, EDGE-3 IDOR)
              |
       +------+----------------------------+
       | yes                               | no / non-assigned id
       v                                   v
  [Child care card]                 [Forbidden / not-authorized  /403]
  (allergies/medical/                (no data rendered)
   special-needs/prefs, AC-2)
       |
   "Log activity"
       |
   [Log care activity] --Save--> entry recorded (actor+timestamp, auditable, AC-4) --> back to care card
```

Error / scope branches:
- **EDGE-2 released mid-session:** child drops off dashboard on refresh; an open care card / pending save
  for that child is denied → returned to dashboard ("no longer in your care").
- **EDGE-3 IDOR:** any direct/guessed `childId` she isn't assigned to → Forbidden, server-side scoped.
- **EDGE-4 one record per child:** a child appears on exactly one Nanuna's dashboard (the assigned one),
  never two — guaranteed upstream by the single `in_care` record per child.
- **AC-5 no billing:** there is no route, link, or data anywhere in J5 to visits/line-items/wallet/money.

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **Mobile-first:** designed for a phone/tablet the caregiver carries; touch targets meet AA size; cards
  and the activity field are thumb-reachable; safety badges legible at arm's length.
- **Safety surfacing:** allergy/medical badges appear on the dashboard card *and* are emphasized on the
  care card — the caregiver must not have to dig for a life-critical allergy. Badges are icon + text.
- **Keyboard / screen reader:** dashboard cards are a navigable list (Tab between, Enter to open); the care
  card is structured with proper headings per safety section so a screen reader user can jump to "Allergies"
  directly; the activity form has a labelled field and clear save feedback.
- **Loading states:** dashboard and care card show skeleton/loading placeholders scoped to her data; never
  optimistically render another caregiver's content. Save shows a busy state then "Activity saved".
- **WCAG AA:** safety information never colour-only (icon + text); contrast ≥ 4.5:1; visible focus rings;
  `role="alert"` on access-denied and validation messages. Empty state vs error state are visually and
  textually distinct (calm vs problem+retry).
- **Bilingual:** Georgian + English throughout, including safety section headings and the per-field "none
  recorded" text; layout tolerates longer Georgian strings; date/time localized.
- **Privacy/scope discipline:** every fetch is scoped by her session-derived id; the UI never sends a
  caregiver id from the client (mirrors AC-3 server enforcement so the client can't even ask for another's data).

## Open Questions

<!-- carry spec OQs -->

- **Q-1 (from spec): Activity-log richness.** v1 is simple free-text notes; structured categories
  (feeding / nap / incident) are deferred. UX ships a single note field with example placeholder text;
  if categories are added later they slot into the same Log-activity screen.
- **Q-2 (from spec): Activity-log entity.** Whether entries live on a new table or as AUDIT_LOG entries is
  a tech decision — no UX impact on the caregiver, but the recent-entries list assumes entries are
  retrievable per child; confirm in tech.
- **Q-3 (UX): Real-time vs refresh for mid-session release (EDGE-2).** Whether the dashboard live-updates
  when a child is released, or drops off on next refresh — spec says "on refresh"; UX assumes
  refresh/poll, flag if push is wanted.

## Decisions Log

- **DL-1:** The Nanuna app is a **separate, minimal app area** (J5) with deliberately no navigation to any
  reception/billing surface — structurally enforcing AC-5 (no billing) and AC-3 (assignment-only scope), not
  just hiding links.
- **DL-2:** Safety-critical data (allergies/medical) is surfaced **twice** — as glanceable badges on the
  dashboard card and emphasized sections on the care card — because a missed allergy is a safety failure
  (AC-2, §4). Always icon + text, never colour alone.
- **DL-3:** All data access is **server-scoped by session id**; the client never supplies a caregiver id.
  A non-assigned direct id (EDGE-3 IDOR) routes to the shared Forbidden screen, rendering no data — the UI
  mirrors the server guarantee so it can't even request another's child.
- **DL-4:** Activity logging is **one simple note field** in v1 (D-3) with example placeholder text; no
  structured categories (Q-1). Empty notes are rejected so no blank entries are recorded.
- **DL-5:** Released-mid-session (EDGE-2) ends access immediately on the next action/refresh, with a calm
  "no longer in your care" message rather than an error — the caregiver's authority is exactly her current
  assignment, no more.
- **DL-6:** Empty state (EDGE-1) is a distinct, calm screen — never an error and never a leak to other
  caregivers' children — because "no assignments" is a normal, frequent state.
