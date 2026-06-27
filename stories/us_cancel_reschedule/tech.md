---
story_id: us_cancel_reschedule
status: draft
author: tech-architect
created: 2026-06-26
services:
  - scheduling
sensitivity: false
verdict: ready
complexity: medium
services_modified: [scheduling]
services_read: [identity]
service_description_review_needed: yes
---

# Tech Design — Cancel / reschedule / no-show

## Summary

This closes the `BOOKINGS` lifecycle: **cancel** (`booked → cancelled`), **reschedule** (window/resource
change, stays `booked`), and **no-show** (`booked → no_show`, operator-only). Cancellation is **free more
than 24h before `start_at`, else a fee of **50% of the booked service price** — the cutoff is
**inclusive of exactly 24h** (≥24h = free, 23h59m = fee — D-1, EDGE-2), evaluated against server
`now()`. The fee is **computed**, not configured: `cancellation_fee_gel = round(service.price_gel * 0.5)`
in integer tetri (§5/§M+1). Scheduling only **records** `cancellation_fee_gel` on the booking and
**signals billing** (`scheduling.booking.cancelled` carrying the fee) to create the LINE_ITEM; **no money moves here**
(OOS-1/OOS-2, cross-service). **Reschedule re-runs the no-double-book check (§M+3.1) + horizon/lead
(D-3)**: it is effectively a re-booking of the window. Because the `EXCLUDE` constraints from
`us_book_appointment` operate on the live row, a reschedule is a single **`UPDATE`** of `start_at`/
`end_at`/`provider_id`/`room_id` that the constraints validate atomically — on conflict the `UPDATE`
fails and the **original booking is left unchanged** (no half-moved state, EDGE-1). Authorization: the
owning **mother** (session `mother_id`) or an **operator** (`reception_admin`); no-show + reverse-no-show
are operator-only (AC-6, AC-3, EDGE-5). No new tables.

## Proposed Approach

- **NestJS `scheduling` module** exposes:
  - `POST /v1/scheduling/bookings/:id/cancel` (mother-owner or `reception_admin`),
  - `PATCH /v1/scheduling/bookings/:id` (reschedule; mother-owner or `reception_admin`),
  - `POST /v1/scheduling/bookings/:id/no-show` (`reception_admin` only),
  - `POST /v1/scheduling/bookings/:id/reverse-no-show` (`reception_admin` only, pre-settlement).
- **Authorization (AC-6):** a `RolesGuard` + an ownership check. A `mother` may act only where
  `bookings.mother_id = auth.uid()` (RLS own-row + an explicit service-layer re-check); `reception_admin`
  may act across mothers. A mother acting on another mother's booking ⇒ 403 (RLS hides the row → 404/403).
- **Cancel (AC-1/AC-2):** load the booking; assert `status = 'booked'` (EDGE-4 — `in_progress`/`done`
  cannot be cancelled here). Compute `free = (start_at - now()) >= 24h` against **server time** (D-1,
  EDGE-2). Set `status = 'cancelled'`; if not free, set `cancellation_fee_gel = round(service.price_gel
  * 0.5)` (50% of the booked service price, integer tetri — D-2) and emit `scheduling.booking.cancelled`
  with the fee (billing creates the LINE_ITEM, OOS-1/OOS-2); if free, leave `cancellation_fee_gel = NULL`.
  The service price is read from the booking's `service_id` (the price at booking time). Write
  `AUDIT_LOG booking.cancelled` (before/after, fee recorded).
  Cancelling frees the provider/room window because `cancelled` is outside the `EXCLUDE` partial `WHERE`
  (AC-1).
- **Idempotent cancel (EDGE-3):** if the booking is **already `cancelled`**, the cancel is a **no-op** —
  no second fee, no duplicate audit state-change, return "already cancelled". (Read-before-write.)
- **Reschedule (AC-4/AC-5/EDGE-1):** assert `status = 'booked'` (EDGE-4). Validate the new window:
  `end_at > start_at`, and `start_at ∈ [now()+1h, now()+30d]` (reuses D-1 horizon/lead — AC-5/D-3). Then a
  single `UPDATE bookings SET start_at, end_at, provider_id?, room_id? WHERE id = :id` — the two `EXCLUDE`
  constraints re-validate against all other active bookings (§M+3.1). On `exclusion_violation` (`23P01`)
  the `UPDATE` aborts and the **row is unchanged** (atomic — EDGE-1); return the AC-4 "slot unavailable"
  409. On success the old window is freed automatically (the row now occupies the new window). Write
  `AUDIT_LOG booking.rescheduled` with **before/after windows**. Booking **stays `booked`**.
- **No-show (AC-3):** operator-only; assert `status = 'booked'` and `start_at < now()` (the time has
  passed). Set `status = 'no_show'`, `cancellation_fee_gel = round(service.price_gel * 0.5)` (50% of the
  booked service price, D-2); emit `scheduling.booking.cancelled` (status `no_show`, fee) for billing;
  write `AUDIT_LOG booking.no_show`.
- **Reverse no-show (EDGE-5):** operator-only, **before settlement**. Set `status` back to `booked` (or a
  `cancelled`/attended resolution per desk policy), clear `cancellation_fee_gel`, and emit a correction
  signal so billing reverses the fee LINE_ITEM (cross-service). Write `AUDIT_LOG booking.no_show_reversed`
  (correction). After settlement it is a billing refund concern (OOS-3).
- **No money movement** — the fee is **computed** as 50% of the booked service price (D-2), never
  hardcoded; the charge is payments' at settlement (OOS-1, Q-2).
- **No schema changes** beyond using the existing `cancellation_fee_gel` column on `BOOKINGS`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/scheduling/bookings/:id/cancel   (mother-owner or reception_admin)
export interface CancelBookingResponse {
  status: 'cancelled' | 'already_cancelled';  // EDGE-3 idempotent
  feeApplied: boolean;                          // true iff within 24h (AC-2)
  cancellationFeeGel: number | null;            // computed = round(service.price_gel * 0.5) tetri (D-2), or null when free
}

// Fee is COMPUTED, not configured (D-2) — 50% of the booked service price, integer tetri.
export function lateCancelNoShowFeeTetri(servicePriceTetri: number): number {
  return Math.round(servicePriceTetri * 0.5); // 50% of the booked service price (§5/§M+1)
}

// PATCH /v1/scheduling/bookings/:id            (reschedule)
export const RescheduleRequest = z.object({
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  providerId: z.string().uuid().optional(),     // optional resource change (AC-4)
  roomId: z.string().uuid().optional(),
}).refine((b) => new Date(b.endAt) > new Date(b.startAt), {
  message: 'end_at must be after start_at', path: ['endAt'],
});
export type RescheduleRequest = z.infer<typeof RescheduleRequest>;
// 200 → Booking (still status='booked', new window)
// 409 → BookingConflictError { code:'slot_unavailable' }  (§M+3.1 — original unchanged, EDGE-1)
// 422 → horizon/lead (AC-5) | end<=start | booking not in 'booked' state (EDGE-4)

// POST /v1/scheduling/bookings/:id/no-show     (reception_admin only)
export interface NoShowResponse { status: 'no_show'; cancellationFeeGel: number | null; }

// POST /v1/scheduling/bookings/:id/reverse-no-show  (reception_admin only, pre-settlement)
export interface ReverseNoShowResponse { status: 'booked'; cancellationFeeGel: null; }

// Free-cancellation cutoff (the 24h rule, D-1). The fee itself is computed, not configured (D-2).
export interface BookingFeePolicy { feePercentOfServicePrice: 50; freeCancelCutoffHours: 24; }
```

### Invariants

- Only the owning **mother** (session `mother_id`, §3) or an authorized **operator** (`reception_admin`) may act; a mother only on her own bookings (AC-6, RLS).
- No-show + reverse-no-show are **operator-only** (AC-3, EDGE-5).
- Cancel/reschedule require `status = 'booked'`; `in_progress`/`done` are rejected (EDGE-4).
- **Free cancellation iff `(start_at - now()) >= 24h`** (inclusive at exactly 24h — D-1, EDGE-2), server-time; else `cancellation_fee_gel = round(service.price_gel * 0.5)` — **50% of the booked service price**, integer tetri (D-2).
- A `cancelled`/`no_show` booking **frees** the provider/room window (outside the `EXCLUDE` partial `WHERE`, AC-1).
- The late-cancel/no-show fee is always **50% of the booked service price** (`round(service.price_gel * 0.5)`, tetri) — computed from the booking's service, never a flat amount (D-2).
- **Reschedule re-runs §M+3.1 (DB `EXCLUDE`) + horizon/lead** (AC-4/AC-5/D-3); on conflict the **original booking is unchanged** (atomic `UPDATE`, EDGE-1); on success it stays `booked` and the old window is freed.
- **Cancel is idempotent** — re-cancelling a `cancelled` booking is a no-op: no second fee, no duplicate audit state-change (EDGE-3).
- No-show requires `status='booked'` and `start_at` passed (AC-3).
- **No money moves here** — the fee is recorded + signalled to billing; the charge is payments' at settlement (OOS-1/OOS-2, Q-2).
- Every cancel/reschedule/no-show/reversal writes `AUDIT_LOG` (before/after) and the booking state changes emit `scheduling.booking.cancelled` where a fee applies (§M+2).

## Schema Changes

**None.** Reuses `public.bookings` (incl. `status`, `cancellation_fee_gel`, the `booking_status` enum,
and the two `EXCLUDE` constraints) from `us_book_appointment`. Reschedule relies on those constraints
operating on the live row; cancel/no-show rely on the partial `WHERE (status IN
('booked','in_progress','done'))` so terminal exits free the window. The cancellation-fee **amount** is
**computed** (50% of the booked service price — D-2), not stored as a separate config or schema field;
the booked `service.price_gel` is read via the booking's `service_id`. `audit_log` is shared (from `us_mother_signup`).

> **DEP note:** if this story is built before `us_book_appointment`, the `BOOKINGS` table + enums + the
> two `EXCLUDE` constraints + `cancellation_fee_gel` must exist first (DEP-1).

## Test Charter

### Happy path
- Cancel a `booked` booking **>24h out** ⇒ `status='cancelled'`, `cancellation_fee_gel` stays NULL, `AUDIT_LOG booking.cancelled`, the provider/room window is freed (a new booking on that window now succeeds). (AC-1)
- Cancel a `booked` booking **within 24h** ⇒ `status='cancelled'`, `cancellation_fee_gel = round(service.price_gel * 0.5)` (**assert the fee equals exactly 50% of the booked service price**, integer tetri — e.g. service ₾60 / 6000 tetri ⇒ fee 3000), `scheduling.booking.cancelled` emitted with that fee, `AUDIT_LOG booking.cancelled` records the fee. (AC-2)
- **Fee rounding:** a service whose 50% is non-integer in tetri (e.g. price 4999 tetri ⇒ 50% = 2499.5) ⇒ `cancellation_fee_gel = round(...)` = 2500. (D-2)
- Operator marks a passed, still-`booked` booking `no_show` ⇒ `status='no_show'`, **fee = 50% of the booked service price** (`round(service.price_gel * 0.5)`), `scheduling.booking.cancelled` (no_show) emitted, `AUDIT_LOG booking.no_show`. (AC-3)
- Reschedule a `booked` booking to a free window (optionally new provider/room) ⇒ window updated via `UPDATE`, stays `booked`, old window freed, `AUDIT_LOG booking.rescheduled` with before/after. (AC-4)

### Boundary / edge cases
- **EDGE-2 24h boundary:** cancel at **exactly** `start_at - 24h` ⇒ **free** (NULL fee); cancel at `start_at - 23h59m` ⇒ **fee = 50% of the booked service price** (`round(service.price_gel * 0.5)`). — pins the inclusive cutoff (D-1) and the computed-fee amount at the boundary (D-2).
- **AC-5 reschedule horizon/lead:** new `start_at` at exactly `now()+1h` ⇒ allowed; `now()+59m` ⇒ 422. `now()+30d` ⇒ allowed; `now()+30d+1m` ⇒ 422. (D-3)
- **EDGE-4 wrong state:** cancel/reschedule on an `in_progress` or `done` booking ⇒ rejected (422); no change.
- **EDGE-3 idempotent cancel:** cancelling an already-`cancelled` booking ⇒ no-op, returns `already_cancelled`, **no second fee**, no duplicate audit state-change.
- **EDGE-5 reverse no-show:** operator reverses a `no_show` before settlement ⇒ `status='booked'`, fee cleared, correction signalled to billing, `AUDIT_LOG booking.no_show_reversed`.
- **Reschedule frees old window:** after a successful reschedule, the **old** window becomes bookable again (the row moved); confirm a new booking on the old window succeeds.

### Failure modes (concurrency — MANDATORY, NON-SKIPPABLE)
- **EDGE-1 / §M+3.1 — reschedule collision (atomic):** booking X reschedules into a window already held by booking Y on the same provider/room **while** a concurrent transaction also targets that window. The `EXCLUDE` constraint on the `UPDATE` guarantees at most one occupant; the losing reschedule fails with `exclusion_violation` and **X is left entirely unchanged** (no half-moved state). **Real parallel transactions** (two DB connections, not mocks; see `writing-concurrency-tests`); assert X still occupies its **original** window afterward and Y is intact.
- **Reschedule vs new booking race:** a reschedule into window W races a fresh `INSERT` into W on the same resource ⇒ exactly one wins; the other gets the 409. Confirms reschedule shares the §M+3.1 constraint space with create.
- **Concurrent double-cancel (EDGE-3 under concurrency):** two simultaneous cancels on the same `booked` booking ⇒ exactly one applies the fee + audit; the other is a no-op (read-before-write / single-row update). **No double fee.**

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres `EXCLUDE` (shared) | **real** (local `supabase start`) | reschedule re-validates §M+3.1 on `UPDATE`; concurrency tests use real parallel transactions |
| identity (auth/role) | real (local Supabase JWT) | mother-owner vs reception_admin (AC-6); no-show operator-only |
| billing (fee LINE_ITEM) | stub / contract | assert `scheduling.booking.cancelled` emitted with the fee; billing creates/reverses the LINE_ITEM (OOS-1/OOS-2) — not implemented here |
| payments (charge at settlement) | none here | OOS-1/Q-2 — money moves at settlement, cross-service |

## Threat Model

**Sensitivity flag:** false

Cancel/reschedule/no-show change booking **state** and **record** a fee, but **no money moves here**
(the charge/refund is payments' at settlement — OOS-1/OOS-2/OOS-3) and there is no PII beyond a mother
reference (scoped by §3), no credentials, and no new external integration. The authz surface — owner
(session `mother_id`) or operator, with operator-only no-show — reuses the existing §3 spine, not a new
one. The reschedule race is a correctness concern handled by the shared `EXCLUDE` constraint + a
mandatory parallel-transaction test ⇒ not security-sensitive per the tech-architect criteria.

### Assets at risk
- Booking integrity (atomic reschedule, no double-book — §M+3.1); fee correctness (no double fee — EDGE-3); a mother's own bookings (scoped by §3).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Mother cancels/reschedules another mother's booking (IDOR) | low | med | owner check (`mother_id = auth.uid()`) + RLS; reception_admin only across mothers (AC-6) |
| Mother marks her own no-show / reverses one | low | low | no-show + reverse are operator-only (AC-3, EDGE-5) |
| Double fee via concurrent/repeat cancel | low | med | idempotent cancel (EDGE-3); single-row update + read-before-write; no double fee |
| Half-moved reschedule under a race | low | med | atomic `UPDATE` gated by `EXCLUDE`; original unchanged on conflict (EDGE-1) |
| Client-clock bypass of the 24h cutoff | low | low | cutoff computed against server `now()` (D-1) |

### Controls required
- Owner/operator authz on every action; no-show + reverse operator-only; RLS own-row for mothers.
- Atomic reschedule `UPDATE` gated by the shared `EXCLUDE` constraints.
- Idempotent cancel (read-before-write); single-row state update.
- Server-time 24h cutoff evaluation.
- Audit every state change with before/after (§M+2).

## Risks

### RISK-1 (med): Reschedule atomicity depends on doing it as a single constrained `UPDATE`
If a build splits reschedule into delete-old + insert-new, a race could leave the booking gone or
doubled. Blast radius: the EDGE-1 "original unchanged" guarantee. Mitigation: implement reschedule as a
**single `UPDATE`** of the existing row so the `EXCLUDE` constraint validates atomically; the mandatory
concurrency test asserts the original is untouched on conflict.

### RISK-2 (low): Fee depends on the booked service price being available
The fee is computed as 50% of the booked service price (D-2), so cancel/no-show must be able to read the
booking's `service.price_gel` (the price at booking time). Blast radius: the recorded fee + downstream
LINE_ITEM. Mitigation: read `service.price_gel` via the booking's `service_id`; tests assert
"fee = round(service.price_gel * 0.5)" against the booked service; no amount is hardcoded.

### RISK-3 (low): Fee charge timing is a billing/payments decision (Q-2)
Whether the fee is charged immediately or accrued to the next/open visit at settlement is cross-service.
Blast radius: UX framing + billing. Mitigation: scheduling only records + signals (OOS-1); the safe
framing is "charged at settlement".

## Non-Functional Requirements
- **NFR-1**: Cancel/no-show p95 < 300ms; reschedule p95 < 400ms (includes the constraint re-check).
- **NFR-2**: Zero double-books and zero half-moved reschedules across the parallel-transaction suite (§M+3.1).
- **NFR-3**: Cancel is idempotent — N repeats record at most one fee + one state-change audit (EDGE-3).

## Dependencies
- **DEP-1**: `BOOKINGS` table + `booking_status` enum + `cancellation_fee_gel` column + the two `EXCLUDE` constraints — from `us_book_appointment` (build first, or create here).
- **DEP-2**: identity JWT (`sub` + `app_metadata.role`) for owner/operator authz + RLS (§3).
- **DEP-3**: `audit_log` + §M+2 audit utility (from `us_mother_signup`).
- **DEP-4**: the booked `service.price_gel` is readable via the booking's `service_id` (the fee is computed as 50% of it — D-2).
- **DEP-5 (downstream, not blocking):** billing consumes `scheduling.booking.cancelled` to create/reverse the fee LINE_ITEM (OOS-1/OOS-2); payments charges at settlement (Q-2).

## Decisions Log

### D-1: Free cancellation window = 24h (inclusive)
**Chosen: free iff `(start_at - now()) >= 24h`, server-time; else a fee of 50% of the booked service price (D-2)**
Rationale (per locked decision + §5, spec D-1/EDGE-2): balances mother flexibility against lost slots; at exactly 24h it is free (23h59m incurs the fee); server-time evaluation avoids client-clock bypass.
Considered and rejected: no free window (penalizes all changes); 48h window (too restrictive); exclusive-at-24h (contradicts EDGE-2).

### D-2: Late-cancel and no-show fee = 50% of the booked service price (computed)
**Chosen: `cancellation_fee_gel = round(service.price_gel * 0.5)`, integer tetri**
Rationale (per the approved §5/§M+1 refinement in business_logic.md): the fee scales with the value of the missed slot — a more expensive booking that is lost late costs the mother more — rather than a one-size flat amount. It is **computed** from the booking's service price, never configured or hardcoded.
Considered and rejected: a single configurable flat fee (does not scale with the booked service's value — the prior model); hardcoding an amount (no business input to a fixed number, and it ignores service price).

### D-3: Reschedule re-applies booking constraints
**Chosen: reschedule re-runs §M+3.1 (`EXCLUDE`) + horizon/lead, as a single atomic `UPDATE`**
Rationale (per locked decision + spec D-3): a reschedule is a re-booking of the window, so it must honor the same no-double-book and horizon/lead rules; doing it as one constrained `UPDATE` keeps it atomic (EDGE-1).
Considered and rejected: skipping the re-check (would allow a double-book on the new window); delete-old + insert-new (non-atomic — RISK-1).

### D-4: No money movement in scheduling
**Chosen: record `cancellation_fee_gel` + signal billing; the charge is payments' at settlement**
Rationale (OOS-1/OOS-2 + §10/§M+1): scheduling owns *when/who/where* and the fee fact, not money movement; billing creates the LINE_ITEM, payments collects at settlement.
Considered and rejected: charging the fee here (crosses the service boundary; duplicates settlement's exactly-once logic).

## Challenges back to BA
(none — verdict: ready. Q-1 is resolved by the approved refinement — the fee is **50% of the booked
service price** (D-2), computed, not a flat/config amount. Q-2 (fee charge timing) carried forward as a
non-blocking, cross-service decision.)
