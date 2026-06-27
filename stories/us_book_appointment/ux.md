---
story_id: us_book_appointment
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Mother books an appointment

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Area: Mother app → Book a Service (routes /app/book, /app/book/:serviceId/slot). This story IS Journey J2 (Mother books a service). Bilingual ka (primary) + en; WCAG AA. Self-service; mother_id is session-derived (§3, AC-6). -->

## Screen Inventory

### Service browse / select

**Entry point:** Mother app nav → **Book a Service** (`/app/book`). First step of Journey J2. Role `mother` (auth + verified).

**Layout:** Mobile-first single column. Optional category filter chips at top; below, a scrollable list/grid of active service cards.

**Components:**

- Category filter chips: `{hair, nail, facial, wellness}` (+ "All").
- Service card per active `SERVICES` row: name, category, duration hint, VAT-inclusive price (₾). Only `active = true` services appear (AC-4 / EDGE-2 binding from us_service_catalog).
- Tapping a card → Slot picker for that service.

**Copy / Labels:**

- Title: "Book a service" / "დაჯავშნე სერვისი".
- Card price sub-label: "from / typical {n} min" framing for the hint — "duration set when you book" / "ხანგრძლივობას ჯავშნისას აირჩევთ" (§5 variable duration).
- Price: ₾ with "VAT incl." / "დღგ-ის ჩათვლით".

**Empty / error states:**

- No active services: "No services available right now" / "ამჟამად სერვისები მიუწვდომელია".
- Load error: "Couldn't load services" / "სერვისების ჩატვირთვა ვერ მოხერხდა" + Retry.
- Note (AC-5): booking is never gated on having a child profile — no "add a child first" interstitial.

---

### Slot picker

**Entry point:** Selecting a service from browse (`/app/book/:serviceId/slot`). The core availability screen.

**Layout:** Single column. Top: chosen service summary. Then a **date selector** across the 30-day horizon (D-1), then **time slots** for the picked date, with **provider** and **room** selection surfacing availability. Sticky "Continue" CTA → Duration adjust.

**Components:**

- Date strip/calendar bounded to **now+1h … now+30 days** (AC-4 / D-1): dates outside the horizon are disabled and visibly unavailable; today's already-passed/under-1h-lead times are disabled.
- Provider picker and Room picker — each option shows live availability for the chosen window; **busy provider/room options are shown disabled with a "busy" marker** so the mother sees why a resource isn't pickable (this is where provider/room availability is surfaced, per §M+3.1). Free options are selectable.
- Time-slot list reflecting overlap math against `booked`/`in_progress` bookings on the selected provider+room; cancelled/no_show do not block (AC-2 note).
- "Continue" CTA (disabled until service + date + time + provider + room chosen).

**Copy / Labels:**

- Title: "Pick a time" / "აირჩიე დრო".
- Provider/Room labels: "Provider" / "სპეციალისტი", "Room" / "ოთახი".
- Busy marker: "Busy" / "დაკავებულია".
- Horizon helper: "Book between 1 hour from now and 30 days ahead" / "დაჯავშნა შესაძლებელია 1 საათიდან 30 დღემდე".

**Empty / error states:**

- No availability for a date: "No free slots on this day — try another date or resource" / "ამ დღეს თავისუფალი დრო არ არის — სცადეთ სხვა დღე ან რესურსი".
- Inactive resource surfaced via a stale form (EDGE-2): the option is absent/disabled; if chosen anyway it's rejected downstream with the slot-unavailable path.
- Load error on availability: inline "Couldn't check availability" / "ხელმისაწვდომობის შემოწმება ვერ მოხერხდა" + Retry.

---

### Duration adjust

**Entry point:** "Continue" from the Slot picker.

**Layout:** Compact panel (inline step or sheet) showing the chosen start time and a duration control that determines `end_at`.

**Components:**

- Duration control (stepper or minute input), **pre-filled from the service's `default_duration_min` hint** but freely adjustable (AC-3 / §5). Changing it recomputes `end_at = start_at + duration` and re-renders the resulting window.
- Live window read-out "[start_at – end_at]".
- "Review" CTA → Booking review & confirm.

**Copy / Labels:**

- Title: "How long?" / "რამდენ ხანს?".
- Hint helper: "Suggested {n} min — adjust as needed" / "შემოთავაზებული {n} წთ — საჭიროებისამებრ შეცვალეთ".
- CTA: "Review booking" / "გადახედე ჯავშანს".

**Empty / error states:**

- EDGE-3 zero/negative duration (`end_at <= start_at`): inline "Duration must be more than 0" / "ხანგრძლივობა უნდა იყოს 0-ზე მეტი"; Review disabled.
- If adjusting the duration now overlaps another booking on the chosen provider/room, the window re-check flags it before review (preempting the §M+3.1 reject) with a "this length overlaps another booking — shorten it or pick another slot" hint.

---

### Booking review & confirm

**Entry point:** "Review booking" from Duration adjust.

**Layout:** Single-column summary card + sticky "Confirm booking" CTA.

**Components:**

- Read-only summary: service, provider, room, date/window `[start_at, end_at)`, VAT-inclusive price (₾).
- "Confirm booking" primary CTA (single-submit guarded).
- "Edit" links back to the relevant step.

**Copy / Labels:**

- Title: "Review & confirm" / "გადახედე და დაადასტურე".
- Price line: VAT-inclusive total (₾), "VAT incl." / "დღგ-ის ჩათვლით".
- CTA: "Confirm booking" / "დაადასტურე ჯავშანი".

**Empty / error states:**

- On confirm, the §M+3.1 DB exclusion check runs; on conflict → **Slot-unavailable notice** (AC-2 / EDGE-1).
- On horizon/lead violation (e.g. time elapsed during the flow) → AC-4 message routes back to the Slot picker.
- Generic submit failure: "Couldn't confirm booking" / "ჯავშნის დადასტურება ვერ მოხერხდა" + Retry; no row created.

---

### Booking confirmed

**Entry point:** Successful confirm (a `BOOKINGS` row at `status = booked`, `visit_id` null, AC-1).

**Layout:** Success screen with details and onward links.

**Components:**

- Success header + check icon.
- Booked appointment details (service, provider, room, window, price).
- Links: "View in My Bookings" (`/app/bookings`, the J4 entry) and "Book another".

**Copy / Labels:**

- Title: "You're booked!" / "ჯავშანი დადასტურდა!".
- Note: a confirmation email follows (owned by notifications, OOS-4) — "We'll email your confirmation" / "დადასტურებას ელფოსტით მიიღებთ".

**Empty / error states:** none (terminal success). Re-entry via My Bookings.

---

### Slot-unavailable notice

**Entry point:** The §M+3.1 rejection at confirm (AC-2 / EDGE-1), or selecting a now-busy resource.

**Layout:** Inline notice on the review/slot step (or a sheet) with a recovery CTA — not a dead end.

**Components:**

- Clear "slot no longer available" message.
- "Pick another slot" CTA returning to the Slot picker with the date retained so the mother can choose a free provider/room/time. Emphasises that **no booking was created** (AC-2).

**Copy / Labels:**

- Title: "That slot was just taken" / "ეს დრო ახლახან დაიკავა".
- Body: "Someone booked this provider or room for an overlapping time. Pick another slot — nothing was charged or booked." / "ამ სპეციალისტს ან ოთახს უკვე დაიკავეს გადაფარულ დროზე. აირჩიეთ სხვა დრო — არც დაჯავშნა და არც გადახდა მომხდარა."
- CTA: "Pick another slot" / "აირჩიე სხვა დრო".

**Empty / error states:** this screen IS the error state for the golden race.

---

## Flow Diagram

```
Journey J2 — Mother books a service

Log in (verified) ─▶ Service browse/select (/app/book)
                          │  [active services only — AC-4]
                          ▼
                     Slot picker (/app/book/:serviceId/slot)
                          │  date within now+1h … +30d (AC-4/D-1)
                          │  provider + room options show availability;
                          │  BUSY resources disabled w/ "busy" (§M+3.1)
                          ▼
                     Duration adjust  (pre-fill from hint, AC-3)
                          │  end_at = start_at + duration
                          │  └─EDGE-3 end<=start ─▶ inline error (blocks Review)
                          ▼
                     Booking review & confirm  (VAT-incl price)
                          │
                  ┌───────┴─────────────────────────────┐
        confirm OK│                                     │ confirm conflict
        (DB exclusion passes)                  (§M+3.1 / EDGE-1: race lost,
                  ▼                              or AC-4 horizon elapsed,
            Booking confirmed                    or EDGE-2 inactive resource)
            BOOKINGS status=booked,                       │
            visit_id=null, audit                          ▼
            booking.created (AC-1)               Slot-unavailable notice
                  │                              "no booking created" (AC-2)
                  ├─▶ My Bookings (/app/bookings) → J4               │
                  └─▶ Book another                  ◀──[Pick another slot]──┘
                                                     (back to Slot picker,
                                                      date retained)

  → Confirmation email + 2h reminder owned by notifications (OOS-4) — not rendered here.
  AC-5: no child-profile gate anywhere in this flow.
```

## Interaction Details

- WCAG AA: contrast ≥ 4.5:1; availability state (free vs busy, in-horizon vs disabled) is conveyed by text/marker + state, never colour alone — disabled provider/room/date options carry an explicit "Busy"/"Unavailable" text and `aria-disabled`.
- Keyboard: date strip, provider/room pickers, time slots, and duration stepper are all keyboard operable with visible focus; the multi-step flow preserves selections on back-navigation.
- The confirm CTA is single-submit guarded (disabled + spinner on press) so a double-tap can't create two attempts; the §M+3.1 constraint is the true backstop, but the UI avoids a self-race.
- Loading states: availability fetch shows skeleton slots; resource availability re-checks on date change (debounced); confirm shows a spinner; the slot-unavailable result is announced via `aria-live="assertive"` so screen-reader users learn the slot was lost.
- The slot-unavailable notice always offers recovery (never a dead end) and explicitly states nothing was booked/charged.
- Bilingual ka-primary; times/dates render with locale-aware formatting; price uses ₾.

## Open Questions

- **Q-1 (carried):** Booking confirmation / reminder email content & timing — owned by notifications, depends on the v1 email provider (§M+4) chosen in /sdlc-stack. UX shows only the "we'll email you" affordance.
- **Q-2 (carried):** Provider↔service category matching in the slot picker (whether to restrict providers to the service's category) is still open (us_providers_rooms Q-1). v1 slot picker offers all active providers regardless of category (EDGE-5).

## Decisions Log

- **UX-D1: Surface busy provider/room as disabled options with a "busy" marker, not hidden.** Showing the resource as present-but-busy makes the §M+3.1 availability legible — the mother sees why a slot is unpickable and can choose another resource/time. Rejected: hiding busy resources (looks like they don't exist) and check-only-on-confirm (no pre-confirm visibility).
- **UX-D2: Duration step pre-fills from the hint but is freely editable.** Implements AC-3/§5 variable duration: the catalog `default_duration_min` only seeds the form. Rejected: fixing the window to the catalog duration (contradicts variable-duration rule).
- **UX-D3: Slot-unavailable is a recoverable notice, not a hard error page.** AC-2/EDGE-1 expect the race-loser to retry; the notice returns to the Slot picker with context and states no booking was created. Rejected: a terminal error screen (forces a full restart).
- **UX-D4: Date selector hard-bounds the 30-day/1h window (D-1) in the UI.** Prevents most AC-4 rejections before submit; server still enforces. Rejected: free date entry validated only on submit (worse feedback loop).
