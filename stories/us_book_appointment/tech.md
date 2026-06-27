---
story_id: us_book_appointment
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

# Tech Design — Mother books an appointment

## Summary

A mother self-books a future treatment by inserting a `BOOKINGS` row at `status = booked`, with
`mother_id` **derived from the session** (never client input — §3, AC-6). The whole story turns on the
**no-double-book golden race (§M+3.1)**, which is enforced **at the database level, not in app code**:
two Postgres **`EXCLUDE` constraints** (via the **`btree_gist`** extension) forbid any two `BOOKINGS`
from having overlapping `tstzrange(start_at, end_at)` for the **same `provider_id`** and (a second
constraint) the **same `room_id`**, each partial on `status IN ('booked','in_progress','done')` so
`cancelled` / `no_show` rows do not block (AC-2). Half-open ranges `[start_at, end_at)` make adjacent
bookings (one's `end_at` = another's `start_at`) **non-overlapping** (EDGE-4). The booking **horizon**
(≤30 days, ≥1h lead — D-1) and `end_at > start_at` (EDGE-3) are validated app-side, with a DB `CHECK`
on `end_at > start_at` as a backstop. Childcare is **optional** — booking is never gated on a child
profile (AC-5). The `service` LINE_ITEM on render is billing's (cross-service, OOS-3) — this story only
emits `scheduling.booking.created`.

## Proposed Approach

- **NestJS `scheduling` module** exposes `POST /v1/scheduling/bookings`; a `RolesGuard` allows `mother`
  (self-service) — `mother_id` is taken from the JWT `sub` (the authenticated user), never the body
  (AC-6). A read endpoint returns only the caller's own bookings (RLS `mother_id = auth.uid()`).
- **Validation pipeline (app-side, before insert):**
  1. `end_at > start_at` (EDGE-3).
  2. Horizon/lead: `start_at >= now() + 1h` and `start_at <= now() + 30d` (D-1, AC-4). Computed
     against server `now()` to avoid client clock trust.
  3. `service_id`, `provider_id`, `room_id` all resolve to **`active = true`** rows (EDGE-2). A
     deactivated resource (from `us_service_catalog` / `us_providers_rooms`) is rejected even via a
     stale form.
- **The insert (the golden race, AC-2 / §M+3.1):** a single `INSERT INTO BOOKINGS (...) VALUES (...)`
  at `status = 'booked'`, `type = 'appointment'`, `visit_id = NULL` (set at arrival, §6). The two
  `EXCLUDE` constraints decide the race **in the database** — no app-level "check availability then
  insert" (that has a TOCTOU gap, D-2). On a constraint violation (`exclusion_violation`, SQLSTATE
  `23P01`) the service catches it and returns the AC-2 "slot no longer available" 409; **no row is
  created** (the insert is atomic).
- **Availability read (`GET /v1/scheduling/availability`):** a best-effort UI helper that surfaces
  busy/free provider+room windows by querying overlapping `booked`/`in_progress` rows. It is **advisory
  only** — the `EXCLUDE` constraint is the sole correctness authority; the read can be stale and the
  insert still wins/loses correctly (UX surfaces busy resources, UX-D1).
- **Audit:** on a successful insert, write `AUDIT_LOG booking.created` (actor = the mother) (§M+2) and
  emit the in-process event `scheduling.booking.created` (payload per the service doc).
- **Childcare optional (AC-5):** no child association is taken or required; booking never checks for a
  child profile.
- **Drizzle** models `BOOKINGS` + the `booking_type` / `booking_status` enums; the `btree_gist`
  extension, the two `EXCLUDE` constraints, the `end_at > start_at` CHECK, and RLS are emitted as SQL
  into `supabase/migrations/` (drizzle-kit cannot express `EXCLUDE` natively — hand-written SQL in the
  generated migration, D-3).

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/scheduling/bookings
export const CreateBookingRequest = z.object({
  serviceId: z.string().uuid(),
  providerId: z.string().uuid(),
  roomId: z.string().uuid(),
  startAt: z.string().datetime(),   // ISO8601; server validates horizon/lead vs now()
  endAt: z.string().datetime(),
}).refine((b) => new Date(b.endAt) > new Date(b.startAt), {
  message: 'end_at must be after start_at', path: ['endAt'],      // EDGE-3
});
// NOTE: mother_id is NEVER in the request — derived from the session (§3, AC-6).
export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

export type BookingType = 'appointment' | 'walk_in';
export type BookingStatus = 'booked' | 'in_progress' | 'done' | 'cancelled' | 'no_show';

export interface Booking {
  id: string;
  motherId: string;          // session-derived
  serviceId: string;
  providerId: string;
  roomId: string;
  visitId: string | null;    // null until arrival (§6)
  type: BookingType;         // 'appointment' here
  startAt: string;
  endAt: string;
  status: BookingStatus;     // 'booked' on create
  cancellationFeeGel: number | null; // null here (set by us_cancel_reschedule)
  createdAt: string;
  updatedAt: string;
}

// 201 Created → Booking
// 409 Conflict → slot taken (the §M+3.1 race loser)
export interface BookingConflictError {
  code: 'slot_unavailable';
  conflictOn: 'provider' | 'room';  // best-effort attribution; see RISK-2
  message: string;
}
// 422 → horizon/lead violation (AC-4) or end<=start (EDGE-3) or inactive resource (EDGE-2)
```

### Invariants

- `mother_id` is **always session-derived** (JWT `sub`), never client input (§3, AC-6); a mother reads only her own `BOOKINGS` (RLS).
- **No two `BOOKINGS` overlap on the same `provider_id`, nor on the same `room_id`,** for overlapping `[start_at, end_at)`, among `status IN ('booked','in_progress','done')` — enforced by DB `EXCLUDE`, not app logic (§M+3.1, AC-2). `cancelled`/`no_show` never block (AC-2).
- Overlap uses **half-open** ranges `[start_at, end_at)`: adjacent bookings (one's end = another's start) do **not** conflict (EDGE-4).
- `end_at > start_at` always (EDGE-3) — app validation + DB CHECK.
- `start_at` ∈ `[now()+1h, now()+30d]` for appointments (D-1, AC-4); evaluated against server time.
- `service_id`/`provider_id`/`room_id` must be `active = true` at insert (EDGE-2).
- `type = 'appointment'`, `status = 'booked'`, `visit_id = NULL` on create (AC-1); `cancellation_fee_gel = NULL`.
- Booking is **never gated on a child profile** — childcare is optional (AC-5).
- Every create writes `AUDIT_LOG booking.created` (§M+2) and emits `scheduling.booking.created`.

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.bookings` | add | The booking spine for scheduling; carries the two `EXCLUDE` constraints. |
| (extension) `btree_gist` | enable | Required for `EXCLUDE` with `=` on a scalar (provider/room id) plus `&&` on a range. |
| `public.audit_log` | (shared) | From `us_mother_signup`; appends `booking.created`. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| bookings | id | uuid | no | gen_random_uuid() | PK |
| bookings | mother_id | uuid | no | — | FK → `auth.users.id`; session-derived (§3) |
| bookings | service_id | uuid | no | — | FK → `services.id` |
| bookings | provider_id | uuid | no | — | FK → `providers.id` |
| bookings | room_id | uuid | no | — | FK → `rooms.id` |
| bookings | visit_id | uuid | yes | NULL | FK → `visits.id`; set at arrival (§6) |
| bookings | type | booking_type (enum) | no | — | enum: appointment, walk_in |
| bookings | start_at | timestamptz | no | — | |
| bookings | end_at | timestamptz | no | — | CHECK `end_at > start_at` (EDGE-3) |
| bookings | status | booking_status (enum) | no | `'booked'` | enum: booked, in_progress, done, cancelled, no_show |
| bookings | cancellation_fee_gel | numeric(10,2) | yes | NULL | set by `us_cancel_reschedule` |
| bookings | created_at | timestamptz | no | now() | |
| bookings | updated_at | timestamptz | no | now() | |

### Constraints (the golden race — §M+3.1)

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- No overlapping booking on the same PROVIDER (active statuses only).
ALTER TABLE public.bookings ADD CONSTRAINT bookings_no_provider_overlap
  EXCLUDE USING gist (
    provider_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('booked','in_progress','done'));

-- No overlapping booking on the same ROOM (active statuses only).
ALTER TABLE public.bookings ADD CONSTRAINT bookings_no_room_overlap
  EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('booked','in_progress','done'));

ALTER TABLE public.bookings ADD CONSTRAINT bookings_window_valid
  CHECK (end_at > start_at);   -- EDGE-3 backstop
```

The `'[)'` bound makes ranges **half-open**, so adjacent bookings do not overlap (EDGE-4). The partial
`WHERE` lets `cancelled`/`no_show` rows coexist freely (AC-2).

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| bookings | (provider_id, tstzrange) | gist (the EXCLUDE) | overlap enforcement + provider availability queries |
| bookings | (room_id, tstzrange) | gist (the EXCLUDE) | overlap enforcement + room availability queries |
| bookings | (mother_id, start_at) | btree | a mother's own bookings list (AC-6) |
| bookings | (status) | btree | filter active vs terminal in availability reads |

### Migration steps

1. `CREATE EXTENSION IF NOT EXISTS btree_gist;` — reversible: `DROP EXTENSION` (if unused).
2. `CREATE TYPE booking_type AS ENUM ('appointment','walk_in');` and `CREATE TYPE booking_status AS ENUM ('booked','in_progress','done','cancelled','no_show');` — reversible: `DROP TYPE`.
3. `CREATE TABLE public.bookings (...)` with FKs + the `end_at > start_at` CHECK — reversible: `DROP TABLE`.
4. Add the two `EXCLUDE` constraints (SQL above) — reversible: `DROP CONSTRAINT`.
5. Create the `(mother_id, start_at)` and `(status)` btree indexes — reversible: `DROP INDEX`.
6. Enable RLS on `public.bookings`: a `mother` may `SELECT`/`INSERT` only rows where `mother_id = auth.uid()`; `reception_admin` may read/write across mothers (for walk-in/cancel stories); service-role bypass. — reversible: disable RLS / drop policies.

## Test Charter

### Happy path
- Authenticated mother books an active service/provider/room for a window 2h ahead, 60min long, no overlap ⇒ `BOOKINGS` row: `mother_id` from session, `type='appointment'`, `status='booked'`, `visit_id=NULL`, `cancellation_fee_gel=NULL`; `AUDIT_LOG booking.created`; `scheduling.booking.created` emitted; 201. (AC-1)
- Mother adjusts the duration; the stored `[start_at,end_at)` reflects her chosen length, not `default_duration_min`. (AC-3)
- Mother books with **no child** specified ⇒ succeeds; no childcare association; never asked for a child profile. (AC-5)
- A mother's bookings read returns only her own rows. (AC-6)

### Boundary / edge cases
- **EDGE-4 (adjacent, half-open):** booking B2 with `start_at == B1.end_at` on the same provider AND same room ⇒ **allowed** (no overlap at the touch point). Mirror test: 1-second overlap ⇒ rejected. — pins the `[)` semantics.
- **AC-4 horizon/lead boundaries:** `start_at` exactly `now()+1h` ⇒ allowed; `now()+59m` ⇒ 422. `start_at` exactly `now()+30d` ⇒ allowed; `now()+30d+1m` ⇒ 422. (D-1)
- **EDGE-3:** `end_at == start_at` and `end_at < start_at` ⇒ 422 (Zod) and the DB CHECK rejects the raw insert. (zero/negative duration)
- **EDGE-2:** booking against an inactive `service`/`provider`/`room` (deactivated mid-flow) ⇒ 422; no row.
- **AC-2 terminal statuses don't block:** an existing `cancelled` (and a `no_show`) booking on provider P / room R for window W ⇒ a new booking on the same P/R/W **succeeds** (the partial `WHERE` excludes them). — pins "cancelled/no_show don't block".

### Failure modes (concurrency — MANDATORY, NON-SKIPPABLE)
- **EDGE-1 / §M+3.1 — the no-double-book race (provider):** two transactions `BEGIN` simultaneously and both `INSERT` a `booked` booking on the **same `provider_id`** for overlapping windows (different rooms), then both `COMMIT`. The `EXCLUDE` constraint guarantees **exactly one commits**; the other fails with `exclusion_violation` (`23P01`) and is mapped to the AC-2 409. **No app-level check-then-insert** — the test must use **real parallel transactions** (two real DB connections, not mocks; see the `writing-concurrency-tests` skill), and must also confirm a count of exactly one `booked` row afterwards.
- **§M+3.1 — the room race:** identical test on the **same `room_id`** (different providers, overlapping windows) ⇒ exactly one commits. — proves the second constraint independently.
- **Loser leaves no trace:** after the race, exactly one `BOOKINGS` row exists for the contested window; the loser created none; the loser receives the 409 with `code: 'slot_unavailable'`. (AC-2)
- **Self-double-submit:** the same mother double-submitting the same window ⇒ at most one row (the `EXCLUDE` is the backstop even for a single client).
- **AC-6 spoofing:** a request carrying a `mother_id` in the body for a different mother ⇒ ignored; the row is created with the session's `mother_id` only (or rejected if the DTO is strict). A mother cannot read another mother's bookings (RLS).

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres `btree_gist` + `EXCLUDE` | **real** (local `supabase start`) | the constraints are the correctness authority; concurrency tests run real parallel transactions |
| identity (auth/role) | real (local Supabase JWT) | `mother_id` from `sub`; RLS own-row reads (AC-6) |
| services/providers/rooms `active` | real | EDGE-2 active-resource check reads sibling-story tables |
| billing (`service` LINE_ITEM) | none here | OOS-3 — created by billing on `booking.done`; this story emits only `booking.created` |
| notifications (confirmation email) | none here | OOS-4 — owned by notifications; event may be emitted, email not rendered |

## Threat Model

**Sensitivity flag:** false

Bookings are not PII-sensitive (a mother's own appointment metadata, scoped by the §3 spine), there is
no money movement here (the fee/charge is billing's), no credentials, and no new external integration.
The authz surface is the existing §3 spine (session-derived `mother_id` + RLS), reused, not changed ⇒
not security-sensitive per the tech-architect criteria. The golden race is a **correctness/concurrency**
concern, handled by the `EXCLUDE` constraint + a mandatory parallel-transaction test, not a security
finding.

### Assets at risk
- Booking integrity (no double-booked provider/room); a mother's own booking list (scoped by §3).

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Double-book via concurrent requests (the golden race) | med | high | DB `EXCLUDE` constraints (provider + room), not app logic (§M+3.1) |
| IDOR — mother books/reads as another mother | low | med | `mother_id` from session only (AC-6); RLS own-row; body `mother_id` ignored |
| Booking against a deactivated resource | low | low | active-resource check at insert (EDGE-2) |
| Clock-skew bypass of horizon/lead | low | low | horizon evaluated against server `now()`, not client time |

### Controls required
- The two `EXCLUDE` constraints (provider + room), partial on active statuses; half-open ranges.
- `mother_id` strictly session-derived; RLS own-row on `bookings` for the `mother` role.
- Server-side horizon/lead evaluation against `now()`.
- Audit `booking.created` (§M+2).

## Risks

### RISK-1 (med): `EXCLUDE` requires `btree_gist` + hand-written migration SQL
drizzle-kit cannot generate `EXCLUDE` constraints natively (D-3); they are hand-written into the
generated migration. Blast radius: the core no-double-book guarantee. Mitigation: the migration is
covered by the mandatory parallel-transaction tests (they fail loudly if the constraint is missing or
mis-scoped); enable `btree_gist` first.

### RISK-2 (low): Conflict attribution (`conflictOn: provider|room`) is best-effort
A single `exclusion_violation` does not say which of the two constraints fired. Blast radius: error
copy only (the UX recovery is the same either way — pick another slot). Mitigation: attribute via the
constraint name in the error detail when available; otherwise return a generic `slot_unavailable`.

### RISK-3 (low): Advisory availability read can be stale
`GET /availability` may show a slot free that loses the race at insert. Blast radius: a wasted attempt.
Mitigation: documented as advisory; the `EXCLUDE` is the sole authority; the UI's slot-unavailable
notice (UX-D3) recovers gracefully and states no booking was created.

## Non-Functional Requirements
- **NFR-1**: Booking insert p95 < 400ms including the constraint check.
- **NFR-2**: The constraint must hold under concurrency with zero double-books across the parallel-transaction test suite (the §M+3.1 guarantee is non-negotiable).
- **NFR-3**: Availability read p95 < 300ms; it is advisory and may be eventually consistent.

## Dependencies
- **DEP-1**: `services` / `providers` / `rooms` tables + their `active` flag (`us_service_catalog`, `us_providers_rooms`).
- **DEP-2**: `btree_gist` extension enabled before the `EXCLUDE` constraints.
- **DEP-3**: identity JWT (`sub` + `app_metadata.role`) for the §3 spine + RLS.
- **DEP-4**: `audit_log` + §M+2 audit utility (from `us_mother_signup`).
- **DEP-5 (downstream, not blocking):** billing consumes `scheduling.booking.created` / `.done` to create the `service` LINE_ITEM (OOS-3); notifications consumes for the confirmation email (OOS-4).

## Decisions Log

### D-1: Booking horizon = 30 days, lead time = 1h
**Chosen: `start_at ∈ [now()+1h, now()+30d]`, evaluated server-side**
Rationale (per locked decision + spec D-1): bounds the bookable window so availability stays manageable; server-time evaluation prevents client-clock bypass.
Considered and rejected: no horizon/lead (unbounded calendar); client-time evaluation (spoofable).

### D-2: No-double-book enforced at the DB level (EXCLUDE), not app logic
**Chosen: two Postgres `EXCLUDE` constraints (provider + room) via `btree_gist`, partial on active statuses, half-open ranges**
Rationale (per locked decision + §M+3.1, spec D-2): an app-level check-then-insert has a TOCTOU gap under concurrency; an `EXCLUDE` constraint makes overlapping inserts atomically impossible. Half-open `[)` ranges give the EDGE-4 adjacency semantics; the partial `WHERE` lets cancelled/no_show coexist (AC-2).
Considered and rejected: app-level availability check before insert (TOCTOU race); advisory locks (more complex, weaker guarantee than a constraint); a single combined constraint (can't express "provider OR room" as one EXCLUDE — needs two).

### D-3: Hand-written `EXCLUDE` SQL in the drizzle migration
**Chosen: author the `EXCLUDE`/extension SQL by hand in the generated migration**
Rationale: drizzle-kit cannot emit `EXCLUDE` constraints; the constraint is the correctness spine so it is written explicitly and covered by the concurrency tests.
Considered and rejected: relying on drizzle to generate it (it can't); a trigger-based check (re-introduces a race window).

### D-4: Childcare optional
**Chosen: booking never requires a child in care**
Rationale (per locked decision + §5): the visit model works with or without a child; treatment booking is independent of childcare.
Considered and rejected: requiring a child profile (contradicts §5 / AC-5).

### D-5: Availability read is advisory, EXCLUDE is authoritative
**Chosen: `GET /availability` is a best-effort UI helper; the constraint decides**
Rationale: a read can always go stale before the insert; making the constraint the sole authority keeps correctness simple and matches UX-D1/UX-D3 (busy resources surfaced, slot-unavailable recoverable).
Considered and rejected: treating the read as authoritative (re-introduces TOCTOU).

## Challenges back to BA
(none — verdict: ready. Q-1 (confirmation/reminder email, notifications) and Q-2 (provider↔service
category matching, `us_providers_rooms` Q-1) carried forward as non-blocking.)
