---
story_id: us_cancel_reschedule
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Cancel / reschedule / no-show

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Area: Mother app → My Bookings (route /app/bookings/:bookingId) AND Reception console → Bookings (/console/bookings/:bookingId). This story IS Journey J4 (Cancellation / reschedule). Role-aware: mother (own bookings only) or reception_admin. Bilingual ka (primary) + en; WCAG AA. -->

## Screen Inventory

### Booking detail

**Entry point:** Mother app → My Bookings list → a booking (`/app/bookings/:bookingId`), or Reception console → Bookings → a booking (`/console/bookings/:bookingId`). The hub for J4 actions. **Role-aware:** a mother sees only her own bookings (AC-6, session `mother_id` §3); an operator sees the desk actions including no-show.

**Layout:** Single-column detail card: booking summary at top, then an actions area whose available actions depend on role and booking state.

**Components:**

- Booking summary: service, provider, room, window `[start_at, end_at)`, status, price (₾ VAT-incl.), and any recorded `cancellation_fee_gel`.
- Actions (state- and role-gated):
  - **Cancel** — shown for `booked` bookings (mother or operator).
  - **Reschedule** — shown for `booked` bookings (mother or operator).
  - **Mark no-show** — shown to **operator only**, only once `start_at` has passed and status is still `booked` (AC-3).
  - **Reverse no-show** — operator-only correction on a `no_show` booking before settlement (EDGE-5).
- A 24h-rule hint near Cancel indicating whether cancellation is currently free or fee-bearing (computed from `start_at`).

**Copy / Labels:**

- Title: "Booking" / "ჯავშანი".
- Actions: Cancel/"გაუქმება", Reschedule/"გადანაცვლება", Mark no-show/"მონიშვნა: არ მოვიდა", Reverse no-show/"არ-მოსვლის გაუქმება".
- Free-window hint: "Free to cancel until {cutoff}" / "უფასო გაუქმება {cutoff}-მდე"; or "A flat fee applies if you cancel now" / "ახლა გაუქმებაზე ფიქსირებული საფასური დაერიცხება".

**Empty / error states:**

- EDGE-4: for `in_progress` or `done` bookings, Cancel/Reschedule are **hidden/disabled** with a note "This booking has started and is managed at the visit" / "ეს ჯავშანი დაიწყო და იმართება ვიზიტიდან".
- AC-6 / not owner / wrong role: forbidden — routes to the cross-cutting Forbidden screen (`/403`); a mother never sees another mother's booking.
- Load error: "Couldn't load booking" / "ჯავშნის ჩატვირთვა ვერ მოხერხდა" + Retry.

---

### Cancel confirmation

**Entry point:** "Cancel" on Booking detail.

**Layout:** Focus-trapped confirmation dialog. The body explicitly states the **24h rule outcome** (AC-1 free vs AC-2 fee).

**Components:**

- Outcome banner computed from `start_at`:
  - **Free** (`start_at` ≥ 24h away, inclusive at exactly 24h — D-1/EDGE-2): "No fee — full cancellation."
  - **Fee** (within 24h — AC-2): states a flat fee will be charged at settlement (amount per config; value OPEN Q-1 — show the configured amount if available, else a generic "flat fee" line, D-2).
- Buttons: Keep booking (default focus, safe) · Confirm cancellation (destructive).

**Copy / Labels:**

- Title: "Cancel this booking?" / "გავაუქმოთ ეს ჯავშანი?".
- Free body: "You're cancelling more than 24h ahead — no fee." / "გააუქმებთ 24 საათზე ადრე — საფასური არ დაგერიცხებათ."
- Fee body: "This is within 24 hours of the appointment, so a flat cancellation fee will be charged at your next settlement." / "ეს ხდება ვიზიტამდე 24 საათში, ამიტომ გაუქმების ფიქსირებული საფასური დაგერიცხებათ ანგარიშსწორებისას."
- Confirm: "Confirm cancellation" / "გაუქმების დადასტურება".

**Empty / error states:**

- EDGE-3 already cancelled: if the booking is already `cancelled`, the action is a no-op — show "This booking is already cancelled" / "ეს ჯავშანი უკვე გაუქმებულია" and no second fee / no duplicate state change.
- Confirm failure: inline "Couldn't cancel" / "გაუქმება ვერ მოხერხდა" + Retry; booking unchanged.
- On success: status → `cancelled`, window freed (§M+3.1), audit `booking.cancelled`; if a fee applied → route to / surface the **Fee-applied notice**.

---

### Reschedule slot picker

**Entry point:** "Reschedule" on Booking detail.

**Layout:** Mirrors the us_book_appointment Slot picker (date strip + provider/room availability + duration), pre-seeded with the current booking, so the mother/operator picks a new window. Re-checks §M+3.1 (AC-4) and horizon/lead (AC-5/D-3).

**Components:**

- Date strip bounded to now+1h … now+30 days (AC-5 — same horizon/lead as booking, D-3).
- Provider + Room pickers surfacing availability for the new window; busy resources disabled with a "busy" marker (§M+3.1). Provider/room may be changed (AC-4).
- Duration control (carried from the original, adjustable).
- "Confirm reschedule" CTA.

**Copy / Labels:**

- Title: "Pick a new time" / "აირჩიე ახალი დრო".
- CTA: "Confirm reschedule" / "გადანაცვლების დადასტურება".
- Horizon helper: "Between 1 hour from now and 30 days ahead" / "1 საათიდან 30 დღემდე".

**Empty / error states:**

- EDGE-1 collision: the new window overlaps an existing booking → DB exclusion rejects; show the §M+3.1 "slot no longer available" message; the **original booking is left unchanged** (atomic — no half-moved state). Recover by picking another slot.
- AC-5 horizon/lead violation: same out-of-window message as us_book_appointment; reschedule blocked.
- No availability for a date: "No free slots — try another date or resource" / "თავისუფალი დრო არ არის".
- On success: window updated, booking stays `booked`, old window freed, audit `booking.rescheduled` (before/after).

---

### No-show confirmation (reception)

**Entry point:** Operator "Mark no-show" on Booking detail (operator-only; `start_at` passed, still `booked`, AC-3).

**Layout:** Focus-trapped confirmation dialog.

**Components:**

- Body confirming the mother didn't arrive and that a flat fee will be recorded (AC-3; amount per config, Q-1).
- Buttons: Cancel · Confirm no-show (destructive-ish).

**Copy / Labels:**

- Title: "Mark as no-show?" / "მოვნიშნოთ როგორც „არ მოვიდა“?".
- Body: "The appointment time has passed without arrival. A flat fee will be recorded and charged at settlement." / "ვიზიტის დრო გავიდა მისვლის გარეშე. ფიქსირებული საფასური ჩაიწერება და დაერიცხება ანგარიშსწორებისას."
- Confirm: "Confirm no-show" / "დადასტურება".

**Empty / error states:**

- If status isn't `booked`/`start_at` not passed: action unavailable (hidden).
- Confirm failure: "Couldn't mark no-show" / "ვერ მოხერხდა" + Retry.
- On success: status → `no_show`, fee recorded, audit `booking.no_show`; surface **Fee-applied notice**. EDGE-5: a "Reverse no-show" correction remains available before settlement.

---

### Fee-applied notice

**Entry point:** After a late cancellation (AC-2) or a no-show mark (AC-3) that recorded a `cancellation_fee_gel`.

**Layout:** Inline notice / toast on the booking detail or confirmation result.

**Components:**

- Message that a flat fee was recorded and **will be charged at settlement** (the fee becomes its own LINE_ITEM on a visit — billing/payments, cross-service; not charged here, OOS-1/OOS-2). Charge timing (immediate vs accrued at settlement) is a billing decision (Q-2).

**Copy / Labels:**

- Title: "A fee was recorded" / "დაფიქსირდა საფასური".
- Body: "A flat {fee} fee will be charged at your next settlement." / "ფიქსირებული {fee} საფასური დაგერიცხებათ შემდეგი ანგარიშსწორებისას." (Show the configured amount if available; otherwise "a flat fee", D-2/Q-1.)

**Empty / error states:** informational only; dismissible.

---

## Flow Diagram

```
Journey J4 — Cancel / reschedule / no-show  (role-aware)

My Bookings (/app/bookings)            Console Bookings (/console/bookings)
        │  (mother — own only, AC-6)            │  (operator)
        └──────────────┬───────────────────────┘
                       ▼
              Booking detail (:bookingId)
        status=booked → actions; EDGE-4 in_progress/done → actions hidden ("managed at visit")
        AC-6 wrong owner/role ─▶ /403 (Forbidden)
                       │
   ┌──────────────┬────┴──────────────┬───────────────────────┐
 Cancel        Reschedule        Mark no-show (operator,    Reverse no-show
   │              │                start_at passed, AC-3)    (operator, pre-settle,
   ▼              ▼                     │                      EDGE-5 correction)
Cancel confirm  Reschedule slot picker │                         │
(24h rule)      (date now+1h..+30d,    ▼                         └─▶ fee removed,
 │  ├─FREE (≥24h, D-1/EDGE-2)          No-show confirm                audit correction
 │  │   ▶ status=cancelled, no fee,    │
 │  │     window freed, audit          ▼
 │  │     booking.cancelled (AC-1)   status=no_show, fee recorded,
 │  └─FEE (<24h, AC-2)                audit booking.no_show (AC-3)
 │      ▶ status=cancelled, fee set,        │
 │        signal billing, audit ───────────┤
 │  EDGE-3 already cancelled = no-op        │
 │                                          ▼
 │                                    Fee-applied notice
 │                                    "charged at settlement" (OOS-1/OOS-2; Q-2)
 ▼
[Reschedule confirm]
  ├─OK ─▶ window updated, stays booked, old window freed,
  │       audit booking.rescheduled (before/after) (AC-4)
  └─EDGE-1 collision / AC-5 out-of-window ─▶ §M+3.1 / horizon msg;
            ORIGINAL booking unchanged (atomic) ─▶ pick another slot

  Fee is signalled to billing as a LINE_ITEM — money moves at settlement (cross-service, OOS-1).
```

## Interaction Details

- WCAG AA: contrast ≥ 4.5:1; the free-vs-fee outcome is stated in text (not colour) on the Cancel dialog; disabled actions for in_progress/done bookings carry an explanatory note, not just a greyed-out control.
- Role-aware rendering: mother and operator share the Booking detail screen but see different action sets (no-show + reverse are operator-only); ownership/role is enforced server-side (AC-6) — the UI hides unavailable actions and falls back to /403 on a forbidden direct hit.
- Keyboard: all dialogs focus-trapped, Esc cancels, focus returns to the trigger; destructive confirms default focus to the safe option (Keep booking / Cancel).
- Idempotency UX (EDGE-3): re-cancelling shows "already cancelled" rather than re-charging; confirm buttons are single-submit guarded.
- Reschedule atomicity (EDGE-1): on a collision the UI keeps the original booking visibly unchanged and offers another slot — it never shows a half-moved state.
- Loading: reschedule availability uses skeletons and re-checks on date change; fee/cancel results announced via `aria-live`.
- Bilingual ka-primary; the fee amount renders in ₾ when configured; dates/times locale-formatted; the 24h cutoff is shown as a concrete local time, not just "24h".

## Open Questions

- **Q-1 (carried):** Flat-fee amount is configurable and OPEN — set by the business before launch. UX shows the configured amount when present, else a generic "flat fee" line (D-2). No UI to set the amount in this story.
- **Q-2 (carried):** Fee charge timing (immediate vs accrued onto the next/open visit at settlement) is a billing/payments decision (cross-service). The Fee-applied notice says "at settlement" as the safe default framing.

## Decisions Log

- **UX-D1: Single role-aware Booking detail screen for mother and operator.** Matches app_map's one "Booking detail" screen with role-aware actions; the no-show and reverse-no-show actions are operator-only (AC-3/EDGE-5), cancel/reschedule are shared. Rejected: separate mother and operator detail screens (duplication; both bind the same booking).
- **UX-D2: Cancel confirmation states the 24h outcome before confirming.** AC-1/AC-2 hinge on the 24h rule (inclusive at exactly 24h, D-1/EDGE-2); showing free-vs-fee in the dialog (with a concrete cutoff time) makes the consequence explicit pre-commit. Rejected: a generic confirm that reveals the fee only after.
- **UX-D3: Reschedule reuses the booking slot picker and re-checks §M+3.1 + horizon/lead.** D-3 makes a reschedule a re-booking of the window; reusing the picker keeps availability/horizon behaviour identical to us_book_appointment, and EDGE-1 keeps the move atomic. Rejected: a lightweight date-only reschedule (would skip resource availability/horizon checks).
- **UX-D4: Fee-applied notice frames money as "charged at settlement", not charged here.** OOS-1/OOS-2: scheduling records and signals the fee; billing/payments move money. The notice avoids implying an immediate charge (Q-2 open). Rejected: a "paid" confirmation (overstates what this story does).
- **UX-D5: Idempotent cancel surfaced as "already cancelled" (EDGE-3).** Prevents a second fee / duplicate audit and gives the user clear feedback. Rejected: a hard error on re-cancel (confusing for a benign repeat).
