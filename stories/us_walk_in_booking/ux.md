---
story_id: us_walk_in_booking
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Reception creates a walk-in

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Area: Reception / Admin console → Bookings → Walk-in create (route /console/bookings/new). Part of the J3 spine. Bilingual ka (primary) + en; WCAG AA. Role reception_admin. -->

## Screen Inventory

### Walk-in create form

**Entry point:** Console nav → **Bookings** (`/console/bookings`) → "New walk-in" button → `/console/bookings/new`. Role `reception_admin`. On-arrival booking for a mother at the desk.

**Layout:** Console shell, single content column. Form sections top-to-bottom: Mother → Service → Window (immediate) → Provider → Room. Sticky footer with Cancel + "Create walk-in".

**Components:**

- Mother picker (search/select the arriving mother — `mother_id` set on the booking, AC-1).
- Service select — active `SERVICES` only (EDGE-3 excludes inactive).
- Window control: start defaults to **now** (D-2 — walk-in skips the 1h-lead/30-day-horizon, AC-4); duration pre-filled from the service hint and adjustable (AC-3).
- Provider picker and Room picker — surface **live availability for the now-window**; busy resources disabled with a "busy" marker (links to the Resource availability view). Only active resources offered (AC-1/EDGE-3).
- Footer: Cancel · "Create walk-in" (single-submit guarded).

**Copy / Labels:**

- Title: "New walk-in" / "ახალი ვიზიტი (walk-in)".
- Section labels: Mother/"დედა", Service/"სერვისი", Provider/"სპეციალისტი", Room/"ოთახი", Starts/"დაწყება (ახლა)".
- Duration helper: "Suggested {n} min — adjust as needed" / "შემოთავაზებული {n} წთ".
- CTA: "Create walk-in" / "შექმნა".
- AC-5 note: childcare optional — no child-in-care requirement.

**Empty / error states:**

- No mother selected: inline "Select the mother" / "აირჩიეთ დედა".
- No active services: "No active services to book" / "აქტიური სერვისი არ არის".
- EDGE-3 inactive resource chosen via stale form → rejected on submit with the resource-busy/invalid path.
- Submit failure: "Couldn't create walk-in" / "შექმნა ვერ მოხერხდა"; values preserved.

---

### Resource availability view

**Entry point:** Inline within / adjacent to the Walk-in create form (a panel or expandable "see who's free now"); shows the current free/busy state of providers and rooms.

**Layout:** Two compact lists or a grid — Providers and Rooms — each item flagged Free or Busy for the now-window.

**Components:**

- Provider availability list: each provider Free (selectable) or Busy (disabled + "busy until {time}" if known) — EDGE-2 visibility into which resources are occupied.
- Room availability list: same Free/Busy treatment.
- Selecting a Free resource fills it into the create form.

**Copy / Labels:**

- Title: "Free right now" / "ახლა თავისუფალი".
- Free/"თავისუფალი", Busy/"დაკავებული".

**Empty / error states:**

- EDGE-2 no free provider or no free room for the window: "No free <providers|rooms> right now — pick another window or wait" / "ამ მომენტში თავისუფალი <სპეციალისტი|ოთახი> არ არის — აირჩიეთ სხვა დრო". The form's Create button is effectively unsatisfiable until a free pair exists.
- Load error: "Couldn't load availability" / "ხელმისაწვდომობის ჩატვირთვა ვერ მოხერხდა" + Retry.

---

### Walk-in confirmed

**Entry point:** Successful creation (a `BOOKINGS` row `type = walk_in`, `status = in_progress`, AC-1/D-1).

**Layout:** Confirmation panel with the created walk-in details and onward action.

**Components:**

- Success header.
- Walk-in details: mother, service, provider, room, window, status `in_progress`.
- Onward link to the mother's open visit / Today (J3 spine — the walk-in binds to the visit at arrival; visit lifecycle is billing/OOS-3).

**Copy / Labels:**

- Title: "Walk-in created" / "Walk-in შეიქმნა".
- Status badge: "In progress" / "მიმდინარე".

**Empty / error states:** none (terminal success).

---

### Resource-busy notice

**Entry point:** The §M+3.1 rejection at submit (AC-2 / EDGE-1) — the chosen provider or room was taken for the overlapping window (including by a racing appointment, EDGE-1).

**Layout:** Inline notice on the create form with a recovery CTA; not a dead end.

**Components:**

- "Resource busy" message naming whether the provider or room conflicts.
- "Pick another resource/window" CTA returning to the form (selections retained, conflicting resource cleared). States no booking was created (AC-2).

**Copy / Labels:**

- Title: "That resource is busy" / "ეს რესურსი დაკავებულია".
- Body: "This provider or room was just booked for an overlapping time. Pick another — nothing was created." / "ეს სპეციალისტი ან ოთახი ახლახან დაიკავეს გადაფარულ დროზე. აირჩიეთ სხვა — ჩანაწერი არ შექმნილა."
- CTA: "Pick another" / "აირჩიე სხვა".

**Empty / error states:** this screen IS the error state for the walk-in golden race.

---

## Flow Diagram

```
J3 spine — Reception creates a walk-in

Console ─▶ Bookings (/console/bookings) ─▶ "New walk-in" ─▶ Walk-in create form (/console/bookings/new)
                                                                │
   ┌────────────────────────────────────────────────────────────┤
   │ Mother · Service(active) · Window(start=now, dur from hint) │
   │ Provider + Room ◀── Resource availability view (Free/Busy)  │
   │                       └─EDGE-2 none free ─▶ "no free resource" (Create unsatisfiable)
   │ AC-4: NO 1h-lead / 30-day-horizon (D-2)                     │
   │ AC-5: childcare optional                                    │
   └────────────────────────────────────────────────────────────┘
                                │
                       Create walk-in (single submit)
                                │
              ┌─────────────────┴──────────────────────┐
   create OK  │                                        │ §M+3.1 conflict
   (DB exclusion passes — shared with appointments)    │ (EDGE-1 race incl. vs appointment;
              ▼                                         │  EDGE-3 inactive resource)
        Walk-in confirmed                               ▼
        BOOKINGS type=walk_in,                  Resource-busy notice
        status=in_progress (D-1),               "nothing created" (AC-2)
        audit booking.created (actor=operator)          │
              │                                  ◀─[Pick another]─┘ (back to form,
              └─▶ Mother's open visit / Today                       selections retained)
                  (binds at arrival — visit = billing/OOS-3)
```

## Interaction Details

- WCAG AA: contrast ≥ 4.5:1; Free/Busy and active/inactive states carry text + state, never colour alone; disabled busy options are `aria-disabled` with explicit "Busy" text.
- Keyboard: mother search, all selects, the duration control, and availability lists are keyboard operable with visible focus; selecting a Free resource from the availability view moves focus logically back into the form.
- "Create walk-in" is single-submit guarded (disabled + spinner) so a double-press can't double-create; the shared §M+3.1 DB constraint (with appointments, EDGE-1) is the true backstop.
- Loading: availability re-checks for the now-window (the window is "now", so availability is time-sensitive — re-fetch on open and on retry); the resource-busy result is announced via `aria-live="assertive"`.
- The resource-busy notice always offers recovery and states nothing was created.
- Bilingual ka-primary; times locale-formatted; the walk-in is attributed to the operator in the audit (actor = operator, AC-1) — surfaced to the operator as the acting identity if shown.

## Open Questions

- **Q-1 (carried):** Auto-suggest the next free provider/room vs always manual selection — deferred to tech/UX. v1 UX: the Resource availability view shows Free options and the operator picks manually; an "auto-pick first free" affordance could be layered on later without changing the form structure.

## Decisions Log

- **UX-D1: Walk-in window defaults to "now" with no horizon/lead controls.** Implements AC-4/D-2 — the lead-time and 30-day-horizon limits of us_book_appointment do not apply to walk-ins; the form starts the window at now and only the §M+3.1 + active-resource checks gate it. Rejected: reusing the mother-facing date picker (irrelevant constraints for an on-arrival booking).
- **UX-D2: Resource availability view is part of this flow (EDGE-2).** The spec calls for reception to see which providers/rooms are occupied so they can pick another; an inline Free/Busy view makes that visible at decision time. Rejected: discovering busy resources only via submit rejection (poor desk UX).
- **UX-D3: Manual resource selection for v1 (Q-1).** Keeps the form explicit and predictable; auto-pick is deferred. Structured so auto-pick can be added later without redesign.
- **UX-D4: Walk-in created directly at in_progress (D-1).** The confirmed screen shows status In progress, matching the on-arrival default; the booked→in_progress→done lifecycle (EDGE-4) still holds if a pre-create path is added later.
