---
story_id: us_walk_in_booking
status: draft
author: tech-architect
created: 2026-06-26
services:
  - scheduling
sensitivity: false
verdict: ready
complexity: small
services_modified: [scheduling]
services_read: [identity]
service_description_review_needed: yes
---

# Tech Design — Reception creates a walk-in

## Summary

`reception_admin` slots an on-arrival walk-in by inserting a `BOOKINGS` row at `type = 'walk_in'`,
`status = 'in_progress'` (created at/near in_progress — D-1), with the arriving mother's `mother_id`.
It **reuses the exact `BOOKINGS` table and the two `EXCLUDE` constraints** defined in
`us_book_appointment` (§M+3.1) — walk-ins and appointments **share one constraint space**, so a walk-in
cannot double-book a provider/room held by a `booked` appointment, and vice-versa (EDGE-1, AC-2). The
two structural differences from the appointment flow: (1) the actor is `reception_admin` acting **for**
the mother (so `mother_id` comes from the chosen mother on the form, not the operator's session — but is
still server-controlled, never from a spoofable field), and (2) the walk-in is **exempt from the
1h-lead / 30-day-horizon** limits because it starts now (D-2, AC-4) — only the no-double-book rule and
the active-resource checks apply. No new tables; this story adds an endpoint + the operator authz path.

## Proposed Approach

- **NestJS `scheduling` module** exposes `POST /v1/scheduling/bookings/walk-in`; a `RolesGuard`
  restricts it to **`reception_admin`** (JWT `app_metadata.role`, §3). The operator is the audit actor.
- **`mother_id` is server-resolved from the chosen mother** on the form (a `motherId` in the request
  that the service validates as an existing `mother`-role user) — reception books on her behalf (§3).
  It is **not** taken from the operator's own session, and the operator cannot inject a non-mother id.
- **Validation pipeline (app-side, before insert):**
  1. `end_at > start_at` (reuses the EDGE-3 rule / DB CHECK from `us_book_appointment`).
  2. **No** horizon/lead check — walk-ins are exempt (D-2, AC-4); `start_at` defaults to ~now.
  3. `service_id`/`provider_id`/`room_id` resolve to **`active = true`** rows (EDGE-3).
  4. `motherId` resolves to an existing user with `role = 'mother'`.
- **The insert (the golden race, AC-2 / §M+3.1):** a single `INSERT INTO BOOKINGS (...)` at
  `type = 'walk_in'`, `status = 'in_progress'`, `visit_id = NULL` (binds to the open visit at arrival —
  billing/OOS-3). The **same two `EXCLUDE` constraints** decide the race in the DB; on
  `exclusion_violation` (`23P01`) return the AC-2 "resource busy" 409 — **no row created**. Because the
  constraint's partial `WHERE` includes `in_progress`, the walk-in both **respects** existing active
  bookings and **blocks** future overlapping ones (EDGE-1).
- **EDGE-4 lifecycle note:** the default is to create directly at `in_progress` (D-1); the
  `booked → in_progress → done` machine still holds if a pre-create-at-`booked` path is added later (no
  schema change needed — the enum already carries `booked`).
- **Availability view (EDGE-2):** the advisory `GET /availability` (from `us_book_appointment`) for the
  now-window surfaces which providers/rooms are free/busy so reception can pick another resource; the
  `EXCLUDE` constraint remains the sole authority.
- **Audit + event:** on success, `AUDIT_LOG booking.created` (actor = the operator, §M+2) and emit
  `scheduling.booking.created` (`type = walk_in`).
- **No schema changes** — reuses `BOOKINGS`, the enums, and the constraints from `us_book_appointment`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/scheduling/bookings/walk-in  (reception_admin only)
export const CreateWalkInRequest = z.object({
  motherId: z.string().uuid(),          // the arriving mother (server-validated as role=mother)
  serviceId: z.string().uuid(),
  providerId: z.string().uuid(),
  roomId: z.string().uuid(),
  startAt: z.string().datetime().optional(), // defaults to ~now() server-side (D-2); NO horizon/lead
  endAt: z.string().datetime(),
}).refine((b) => !b.startAt || new Date(b.endAt) > new Date(b.startAt), {
  message: 'end_at must be after start_at', path: ['endAt'],   // reuses EDGE-3
});
export type CreateWalkInRequest = z.infer<typeof CreateWalkInRequest>;

// Reuses the Booking read model + BookingConflictError from us_book_appointment:
//   201 Created → Booking (type='walk_in', status='in_progress', visit_id=null)
//   409 Conflict → BookingConflictError { code:'slot_unavailable', conflictOn:'provider'|'room' }
//   422 → end<=start (EDGE-3) | inactive resource (EDGE-3) | motherId not a mother
```

### Invariants

- Actor is **`reception_admin`** (§3); the operator is the `AUDIT_LOG` actor.
- `mother_id` is **server-resolved** from the chosen mother (validated `role='mother'`), never from the operator's session and never a free-form spoofable field (§3, AC-1).
- Walk-in is created `type = 'walk_in'`, `status = 'in_progress'`, `visit_id = NULL` (D-1, AC-1).
- **Same `EXCLUDE` constraint space as appointments** — walk-ins and appointments cannot double-book each other (EDGE-1, §M+3.1, AC-2); `cancelled`/`no_show` don't block.
- **No 1h-lead / 30-day-horizon** applies to a walk-in (D-2, AC-4); only no-double-book + active-resource checks gate it.
- `service_id`/`provider_id`/`room_id` must be `active = true` (EDGE-3).
- `end_at > start_at` (EDGE-3, reused).
- Childcare optional — never gated on a child (AC-5).
- Every create writes `AUDIT_LOG booking.created` (§M+2) and emits `scheduling.booking.created`.

## Schema Changes

**None.** This story reuses the `public.bookings` table, the `booking_type` / `booking_status` enums,
the two `EXCLUDE` constraints (`bookings_no_provider_overlap`, `bookings_no_room_overlap`), the
`end_at > start_at` CHECK, and the indexes — all defined in `us_book_appointment`. The only RLS delta is
that the walk-in endpoint relies on the `reception_admin` cross-mother write policy already specified on
`bookings` (step 6 of the `us_book_appointment` migration). If `us_walk_in_booking` is built before
`us_book_appointment`, the `BOOKINGS` migration (including `btree_gist` + the `EXCLUDE` constraints) must
be created here instead — they are a hard dependency (DEP-1).

## Test Charter

### Happy path
- `reception_admin` creates a walk-in for mother M (active service/provider/room, window starting now) ⇒ `BOOKINGS` row `type='walk_in'`, `status='in_progress'`, `mother_id=M`, `visit_id=NULL`; `AUDIT_LOG booking.created` actor = operator; `scheduling.booking.created` emitted; 201. (AC-1, D-1)
- Reception sets a custom walk-in length ⇒ `[start_at,end_at)` reflects the chosen duration, not `default_duration_min`. (AC-3)
- Walk-in created with **no child** ⇒ succeeds; no childcare association. (AC-5)
- A walk-in starting `now()` (well under the 1h lead and trivially within 30d) ⇒ **accepted** — the appointment horizon/lead does not apply. (AC-4, D-2) — explicit "no horizon" assertion.

### Boundary / edge cases
- **EDGE-3 inactive resource:** walk-in against a deactivated service/provider/room ⇒ 422; no row.
- **EDGE-3 window:** `end_at <= start_at` ⇒ 422.
- **EDGE-4 lifecycle:** default create is `in_progress`; a row pre-created at `booked` (if that path is exercised) can transition `booked → in_progress`; the enum supports both. — confirms the lifecycle holds.
- **AC-2 terminal don't block:** an existing `cancelled`/`no_show` booking on the same provider/room/window ⇒ the walk-in succeeds (partial `WHERE`). 
- **`mother_id` validation:** a `motherId` that is not a `mother`-role user ⇒ 422; no row.

### Failure modes (concurrency — MANDATORY, NON-SKIPPABLE)
- **EDGE-1 / §M+3.1 — walk-in vs appointment race (provider):** transaction A inserts a `booked` appointment and transaction B inserts an `in_progress` walk-in on the **same `provider_id`** for overlapping windows, both committing concurrently ⇒ the shared `EXCLUDE` constraint lets **exactly one** commit; the loser gets the AC-2 409. **Real parallel transactions** (two DB connections, not mocks; see the `writing-concurrency-tests` skill); assert exactly one active row on that provider/window afterward — proving walk-ins and appointments share one constraint space.
- **§M+3.1 — walk-in vs walk-in race (room):** two concurrent walk-ins on the **same `room_id`** for overlapping windows ⇒ exactly one commits.
- **Loser leaves no trace:** after the race, exactly one active `BOOKINGS` row exists for the contested resource/window; the loser created none and received the 409.
- **EDGE-2 no free resource:** when every provider (or every room) is busy for the now-window, no walk-in can be created; the availability view shows the busy resources. (visibility, not a crash)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres `EXCLUDE` (shared) | **real** (local `supabase start`) | the same constraints as `us_book_appointment`; the cross-type race test is mandatory |
| identity (auth/role) | real (local Supabase JWT) | reception_admin guard; `mother_id` resolved/validated server-side |
| services/providers/rooms `active` | real | EDGE-3 active-resource check |
| billing (visit binding + `service` LINE_ITEM) | none here | OOS-3 — walk-in binds to the open visit at arrival; visit lifecycle + line item are billing |

## Threat Model

**Sensitivity flag:** false

A walk-in is operator-created booking metadata for a mother; no PII beyond a mother reference (scoped by
§3), no money movement (billing/payments own the fee + charge), no credentials, no new integration. The
authz surface — `reception_admin` guard + server-resolved `mother_id` — reuses the existing §3 spine.
The golden race is a correctness concern handled by the shared `EXCLUDE` constraint + a mandatory
cross-type parallel-transaction test ⇒ not security-sensitive per the tech-architect criteria.

### Assets at risk
- Booking integrity (no double-book across walk-ins **and** appointments — one constraint space).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Double-book (walk-in vs appointment) under concurrency | med | high | shared DB `EXCLUDE` constraints (provider + room), not app logic (§M+3.1, EDGE-1) |
| Operator slots onto an inactive resource | low | low | active-resource check at insert (EDGE-3) |
| `mother_id` points at a non-mother / wrong user | low | low | server-side validation that `motherId` is a `mother`-role user |

### Controls required
- The shared `EXCLUDE` constraints (from `us_book_appointment`), covering `in_progress` walk-ins.
- `reception_admin` guard; `mother_id` server-resolved + validated (`role='mother'`).
- Audit `booking.created` with actor = operator (§M+2).

## Risks

### RISK-1 (med): Hard dependency on the `us_book_appointment` constraints
The no-double-book guarantee here is entirely the `EXCLUDE` constraints from `us_book_appointment`. Blast
radius: if those are missing/mis-scoped, walk-ins double-book. Mitigation: DEP-1 ordering (build the
`BOOKINGS` migration first); the mandatory cross-type concurrency test fails loudly if the shared
constraint isn't covering `walk_in`/`in_progress` rows.

### RISK-2 (low): `start_at` defaulting to "now" needs a stable server clock
A walk-in's window anchors on server `now()`. Blast radius: trivial. Mitigation: use server time
consistently; allow an explicit `startAt` for a slight pre-arrival pre-create (EDGE-4).

## Non-Functional Requirements
- **NFR-1**: Walk-in insert p95 < 400ms including the constraint check.
- **NFR-2**: Zero double-books across the parallel-transaction suite (the shared §M+3.1 guarantee).

## Dependencies
- **DEP-1**: `BOOKINGS` table + `booking_type`/`booking_status` enums + `btree_gist` + the two `EXCLUDE` constraints + the `end_at > start_at` CHECK + the `reception_admin` cross-mother RLS policy on `bookings` — all from `us_book_appointment` (build that first, or create them here).
- **DEP-2**: identity JWT (`app_metadata.role`) for the reception_admin guard; the users table for `mother_id` validation.
- **DEP-3**: `audit_log` + §M+2 audit utility (from `us_mother_signup`).
- **DEP-4 (downstream, not blocking):** billing binds the walk-in to the open visit at arrival and creates the `service` LINE_ITEM on render (OOS-3).

## Decisions Log

### D-1: Walk-in created at `in_progress`
**Chosen: default `status = 'in_progress'` on creation**
Rationale (per locked decision + §5, spec D-1): a walk-in is on-arrival and typically starts immediately, so it is created already at in_progress rather than booked.
Considered and rejected: always create at `booked` then transition (extra step for the common case — the `booked` path stays available for a pre-create, EDGE-4).

### D-2: Walk-in exempt from lead-time / horizon
**Chosen: no 1h-lead / 30-day-horizon for walk-ins**
Rationale (per locked decision + spec D-2): those limits exist for future appointments; a walk-in starts now by definition. The no-double-book rule (§M+3.1) and active-resource checks still apply.
Considered and rejected: applying the appointment horizon/lead (would reject a legitimate on-arrival booking).

### D-3: `mother_id` server-resolved, not operator session
**Chosen: reception books for a chosen mother; `mother_id` validated server-side as a `mother`-role user**
Rationale (§3): reception acts on the mother's behalf, so the booking belongs to *her*, not the operator; validating the role prevents slotting onto a non-mother account.
Considered and rejected: taking `mother_id` from the operator session (wrong — it would attribute the booking to the operator); trusting an unvalidated body field (lets a wrong/non-mother id through).

### D-4: Reuse the appointment constraint space (one set of EXCLUDE constraints)
**Chosen: walk-ins and appointments share the same `BOOKINGS` table + `EXCLUDE` constraints**
Rationale (per locked decision + EDGE-1): the no-double-book rule must hold regardless of `type`; one constraint space guarantees a walk-in and an appointment cannot both hold the same provider/room/window.
Considered and rejected: a separate walk-in table/constraint (would let a walk-in and an appointment double-book the same resource — defeats §M+3.1).

## Challenges back to BA
(none — verdict: ready. Q-1 (auto-suggest the next free provider/room) carried forward as non-blocking;
v1 uses manual selection via the advisory availability view.)
