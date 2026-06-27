---
story_id: us_booking_confirmation_email
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Booking confirmation & reminder

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- EVENT-DRIVEN / NON-INTERACTIVE: no app screen. The UX surface is the rendered email(s) themselves
     (System / Transactional in ux/app_map.md). Stack: Resend + React Email. -->

## Screen Inventory

There are **no navigable app screens** for this story. The surfaces below are two rendered
transactional **emails** (the mother-facing artifacts) and an internal status row.

### Booking confirmation email (rendered)

**Entry point:** Not a route. Emitted by `notifications` when it consumes
`scheduling.booking.created` (AC-1). Delivered via Resend; templated with React Email.

**Layout:**
- **Header band** — Nanuna logo (hosted PNG), centered.
- **Confirmation banner** — "Booking confirmed" with a check/calendar accent.
- **Details block** — a compact key/value table: Service · Provider · Room · Date · Time window.
- **Footer** — calendar-style date echo, support contact, "manage in the app" line (text only — no deep-link gating in v1), no unsubscribe (transactional).

**Components:**
- Logo image (with `alt`).
- Single-column ≤600px container.
- Details table (label/value rows; one row per field).
- Optional secondary text link to My Bookings (informational).

**Copy / Labels:** (Georgian primary + English fallback)
- Subject (ka): „თქვენი ჯავშანი დადასტურდა — Nanuna" · (en): "Your booking is confirmed — Nanuna"
- Banner: „ჯავშანი დადასტურდა" / "Booking confirmed"
- Field labels: სერვისი/Service · სპეციალისტი/Provider · ოთახი/Room · თარიღი/Date · დრო/Time
- Body: „ველოდებით თქვენს ვიზიტს." / "We look forward to seeing you."

**Empty / error states:**
- Optional fields (e.g., room) omit their row cleanly if absent.
- Send failure surfaces only on the internal indicator (AC-3), not in the email.

### Booking reminder email (rendered)

**Entry point:** Not a route. Sent when the clock reaches **2 hours before** appointment start, for
a still-valid booking (AC-2). Suppressed/rescheduled if the booking is cancelled/no-show/moved
(AC-4) and not scheduled for walk-ins/same-day <2h (AC-5).

**Layout:** Same shell as the confirmation, with a **time-forward** emphasis: "Your appointment is in ~2 hours" headline above the same details table; a softer accent than the confirmation.

**Components:** Logo, single-column container, "starts in 2 hours" headline, the same details table.

**Copy / Labels:** (Georgian primary + English fallback)
- Subject (ka): „შეხსენება: ვიზიტი 2 საათში — Nanuna" · (en): "Reminder: your appointment in 2 hours — Nanuna"
- Headline: „თქვენი ვიზიტი დაიწყება ~2 საათში" / "Your appointment starts in ~2 hours"
- Reuses the same field labels as the confirmation.

**Empty / error states:** Never rendered for a cancelled/no-show booking (AC-4); never rendered for a past/old time window (EDGE-2, EDGE-3).

### Send-status indicator (internal)

**Entry point:** Not mother-facing. Two `NOTIFICATIONS` rows per booking journey
(`kind ∈ {booking_confirmation, booking_reminder}`, `status ∈ {queued, sent, failed}`, `sent_at`)
for support visibility (AC-3). No dedicated v1 admin screen — shared internal indicator in app_map's
System/Transactional section.

**Layout / Components / Copy:** status chip per row + kind + recipient + timestamp + bounce reason where available. Display only; never alters the booking lifecycle.

---

## Flow Diagram

<!-- Cross-refs ux/app_map.md Journey J2 (Mother books a service); confirmation = the *Confirmation email*
     node and reminder = the *2h reminder email* node in J2. Cancellation suppression cross-refs J4. -->

```
J2 — Mother books a service (app_map)
  [Booking confirmed screen] --(scheduling: booking.created event)-->
                                                  │
                                                  ▼
                          notifications: consume (idempotent per booking AC-6)
                          already sent? ── yes ──> NO-OP  [AC-6 / EDGE-4]
                                                  │ no
                          ┌───────────────────────┴────────────────────────┐
                          ▼                                                  ▼
        render Booking confirmation email                      schedule reminder @ (start − 2h)
        insert NOTIFICATIONS(kind=booking_confirmation)        IF start ≥ 2h away  [AC-1]
                          │                                     ELSE no reminder (walk-in / <2h) [AC-5]
                          ▼
              submit to Resend ──accepted──> status=sent + AUDIT_LOG  [AC-3]
                              └─rejected/timeout──> status=failed (+reason) retry  [EDGE-1,5]


  Reminder fires:  clock reaches (start − 2h)
        booking still booked? ──no──> SUPPRESS (cancelled/no_show/moved)  [AC-4]  (cross-ref J4)
        moved earlier inside 2h window? ──> fire-now best-effort or skip; never old time [EDGE-2]
                          │ yes
                          ▼
        render Booking reminder email
        insert NOTIFICATIONS(kind=booking_reminder)
                          │
                          ▼
              submit to Resend ──accepted──> status=sent + AUDIT_LOG  [AC-3]
                              └─provider down at due time──> failed; not force-sent late [EDGE-3]
```

## Interaction Details

- No interactions inside the emails (informational; optional secondary "My Bookings" text link only). The mother's booking-management actions live in app screens (J4), not here.
- Email-client constraints: inline CSS (React Email), table layout, ~600px max width, no external CSS/JS, system font stack, dark-mode-safe colors, bulletproof rendering for Outlook. The details table must degrade gracefully on narrow mobile widths (single-column stacking).
- Accessibility: logo `alt`; the details table uses proper label/value semantics and reads coherently in a screen reader; full **plain-text multipart fallback** repeating service/provider/room/date/time. Date/time formatted with explicit timezone to avoid ambiguity.
- Localization: Georgian primary + English fallback inline; UTF-8 throughout for Georgian glyphs. Date/time presented in the venue's local timezone.
- Reminder timing is the key non-visual interaction: scheduling/cancellation of the delayed send is a tech concern (Q-2) but the UX contract is "reminder reflects the *current* booking time or is not sent."

## Open Questions

- **Q-1 (carried from spec):** Email provider was undecided (§M+4); stack now selects **Resend + React Email** — from-address and bounce handling finalized in tech.
- **Q-2 (carried from spec):** Reminder scheduling mechanism (delayed job vs. periodic sweep) and how it is cancelled/rescheduled on booking change — deferred to tech/stack.
- **Q-3 (carried from spec):** Reminder behaviour for walk-ins / same-day <2h bookings (AC-5 proposes "no future reminder") — product to confirm.
- **Q-UX-1:** Bilingual presentation — single email with both languages vs. per-recipient locale. Confirm whether a locale preference exists.
- **Q-UX-2:** Should the confirmation include an .ics calendar attachment in v1, or is the in-body details table sufficient? (Not in spec; raised for product.)

## Decisions Log

- **DL-1:** No app screen authored — System/Transactional surface. The deliverable is two rendered email designs (confirmation + reminder), per `side: system`.
- **DL-2:** Confirmation and reminder share one email shell (logo / single-column ≤600px / details table) with different headlines and accents, to keep the Nanuna look consistent and minimize template surface on Resend + React Email.
- **DL-3:** Details rendered as a label/value table (Service/Provider/Room/Date/Time) with graceful omission of absent optional rows and mobile stacking.
- **DL-4:** Reminder suppression on cancel/no-show/move is honored at render/schedule time — the email never shows a stale time (cross-refs J4); booking-management UI is out of scope (OOS-1/OOS-2).
- **DL-5:** Bilingual (Georgian primary, English fallback) inline + plain-text multipart alternative for accessibility and deliverability.
