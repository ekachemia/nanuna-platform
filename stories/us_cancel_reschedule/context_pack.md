---
story_id: us_cancel_reschedule
services: [scheduling]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§5 Booking", "§10 Settlement", "§M Entities & schema (BOOKINGS)", "§M+1 Money model", "§M+2 Audit requirements", "§M+3.1 No double-booking"]
---

# Context Pack — us_cancel_reschedule

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: scheduling

### Relevant Entities
- **`BOOKINGS`** (reused; table + constraints from `us_book_appointment`) — this story drives the
  lifecycle exits + reschedule.
  - `status booking_status` — transitions: `booked → cancelled`, `booked → no_show`, `no_show → booked`
    (reverse, EDGE-5), and reschedule (stays `booked`, window/resource changes). `in_progress`/`done`
    are **not** cancel/reschedule-able here (EDGE-4).
  - `cancellation_fee_gel numeric(10,2) NULL` — set to **50% of the booked service price**
    (`round(service.price_gel * 0.5)`, tetri — D-2) on late-cancel/no-show; NULL when free.
  - the two `EXCLUDE` constraints (provider + room) re-validate on reschedule `UPDATE` (§M+3.1).
- **`public.audit_log`** (shared, from `us_mother_signup`).

### The 24h rule + fee (§5, §M+1)
**Free cancellation iff `(start_at - now()) >= 24h`** (inclusive at exactly 24h — D-1, EDGE-2),
evaluated against **server time**; otherwise `cancellation_fee_gel = round(service.price_gel * 0.5)` —
**50% of the booked service price** (integer tetri — D-2), computed from the booking's service, never a
flat/config amount and never hardcoded. **No money moves in scheduling** (D-4): scheduling records
the fee + emits `scheduling.booking.cancelled`; billing creates the LINE_ITEM (OOS-1/OOS-2); payments
charges at settlement (§10, Q-2).

### Reschedule = re-booking (§M+3.1, D-3)
A reschedule is a single atomic **`UPDATE`** of `start_at`/`end_at`/`provider_id?`/`room_id?` that the
shared `EXCLUDE` constraints re-validate; horizon/lead (≥1h, ≤30d) is re-checked (AC-5). On
`exclusion_violation` (`23P01`) the `UPDATE` aborts and the **original booking is unchanged** (no
half-moved state — EDGE-1). On success it stays `booked` and the old window frees. **Concurrency tests
MUST use real parallel transactions** (non-skippable; see `writing-concurrency-tests`) and assert the
original is untouched on conflict.

### Relevant Workflows (§5/§10)
- Cancel (mother-owner or operator): state→cancelled, free/fee per 24h rule, audit, free the window.
- Reschedule (mother-owner or operator): re-check §M+3.1 + horizon/lead, atomic UPDATE, audit before/after.
- No-show (operator only): passed + still booked → no_show, fee recorded, audit, signal billing.
- Reverse no-show (operator only, pre-settlement): no_show → booked, fee cleared, correction signalled.

### Invariants That Apply
- Owner (`mother_id = auth.uid()`, §3) or operator (`reception_admin`); a mother only on her own bookings (AC-6, RLS).
- No-show + reverse are operator-only (AC-3, EDGE-5).
- Cancel/reschedule require `status='booked'` (EDGE-4).
- Free cancel iff ≥24h before `start_at` (inclusive — D-1, EDGE-2), server-time; else fee = 50% of the booked service price (`round(service.price_gel * 0.5)`, tetri — D-2).
- Cancelled/no_show free the provider/room window (outside the `EXCLUDE` partial WHERE, AC-1).
- Reschedule re-runs §M+3.1 + horizon/lead, atomic; original unchanged on conflict (EDGE-1, AC-4/AC-5).
- Cancel is idempotent — re-cancel = no-op, no second fee, no duplicate audit (EDGE-3).
- No money moves here — fee recorded + signalled; charge is payments' at settlement (OOS-1/OOS-2, Q-2).
- Every state change writes `AUDIT_LOG` before/after (§M+2); fee-bearing exits emit `scheduling.booking.cancelled`.

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| scheduling → identity | identity service | JWT `sub` + `app_metadata.role` | owner vs operator authz (AC-6); RLS own-row for mothers (§3). |
| scheduling → billing | billing service | event `scheduling.booking.cancelled` (+ fee) | billing creates/reverses the fee LINE_ITEM (OOS-1/OOS-2) — not implemented here. |
| scheduling → payments | payments service | (none directly) | the fee is charged at settlement (§10, Q-2) — cross-service, OOS-1. |
| scheduling (internal) | `us_book_appointment` | shared `BOOKINGS` + `EXCLUDE` constraints | reschedule re-uses the §M+3.1 constraints (DEP-1). |
| scheduling (internal) | `SERVICES` / booking `service_id` | DB read | the booked `service.price_gel` — the fee is computed as 50% of it (D-2). |
