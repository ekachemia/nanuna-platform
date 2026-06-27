---
story_id: us_book_appointment
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: false
---

# Independent design review — Mother books an appointment

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (successful booking) | yes — single INSERT, status=booked, visit_id=NULL, audit + event | yes — Happy path "Authenticated mother books …" | ok |
| AC-2 (no double-book, DB-level) | yes — two `EXCLUDE` constraints (provider + room), partial on active statuses | yes — Failure (MANDATORY) "no-double-book race (provider)" + "room race" + "loser leaves no trace" | ok |
| AC-3 (variable duration) | yes — booker sets `[start_at,end_at)`; hint pre-fills only | yes — Happy path "Mother adjusts the duration" | ok |
| AC-4 (horizon + lead) | yes — server-time `start_at ∈ [now()+1h, now()+30d]` | yes — Boundary "horizon/lead boundaries" (1h, 59m, 30d, 30d+1m) | ok |
| AC-5 (childcare optional) | yes — never gated on a child | yes — Happy path "books with no child specified" | ok |
| AC-6 (mother scoping) | yes — `mother_id` from JWT `sub`; RLS own-row | yes — Failure "AC-6 spoofing" + own-row read | ok |
| EDGE-1 (concurrent identical, the race) | yes — `EXCLUDE` is sole authority, no check-then-insert | yes — Failure (MANDATORY) real parallel transactions, exactly-one assertion | ok |
| EDGE-2 (inactive resource) | yes — active=true check at insert | yes — Boundary "booking against an inactive service/provider/room" | ok |
| EDGE-3 (end_at <= start_at) | yes — Zod refine + DB CHECK backstop | yes — Boundary "end==start and end<start ⇒ 422 + DB CHECK" | ok |
| EDGE-4 (adjacent boundary allowed) | yes — half-open `[)` ranges | yes — Boundary "start_at == B1.end_at allowed; 1-sec overlap rejected" | ok |
| EDGE-5 (cross-category allowed) | yes — conflict is time/resource only | yes — covered by invariants; cross-category not gated | ok |

## Findings

### F-1 (advisory · concurrency) — golden-race design is correct; one self-race note
I attacked the §M+3.1 design hard and it holds. The two `EXCLUDE USING gist` constraints — one on
`(provider_id WITH =, tstzrange(start_at,end_at,'[)') WITH &&)` and a second on `room_id`, each
partial on `status IN ('booked','in_progress','done')` — are the right and only sound construction:
two constraints are required because Postgres cannot express "provider OR room" in a single EXCLUDE
(the design's D-2 rejected-alternative reasoning is correct). Half-open `[)` gives EDGE-4 adjacency,
the partial WHERE gives AC-2's "cancelled/no_show don't block," `btree_gist` is correctly required for
`=` on a scalar alongside `&&` on a range, and the mandatory test uses real parallel transactions
(two connections) on BOTH provider and room independently, asserting exactly-one-row. The race is
defeated. The "self-double-submit" charter line also covers the single-client TOCTOU. No gap.
**Suggested fix:** none. (Noted positively so the verify engine knows the race coverage was
adversarially checked.) **Ref:** AC-2 / EDGE-1 / §M+3.1

### F-2 (advisory · contract) — DTO does not strictly forbid a body `mother_id`
AC-6 is enforced (mother_id from `sub`, RLS own-row, charter has a spoofing test). The `CreateBookingRequest`
Zod schema simply omits `motherId` rather than using `.strict()`, so an extra body `mother_id` would be
silently dropped rather than rejected. The charter's spoofing test accepts either "ignored or rejected,"
so behavior is safe, but `.strict()` would make the intent unambiguous and reject unexpected fields.
**Suggested fix:** consider `z.object({...}).strict()` on the request DTO so spoofed fields 422 rather
than being silently ignored. **Ref:** AC-6 / Typed Contract Slot

### F-3 (advisory · idempotency) — no client idempotency key on create
A mother double-tapping Confirm is handled by the UI single-submit guard and ultimately by the
`EXCLUDE` constraint (two identical overlapping inserts ⇒ one wins, one 409). That is correct for the
overlap case. But two *non-overlapping-but-intended-as-one* taps are not de-duplicated (they would
create two adjacent bookings). This is a minor product nicety, not a correctness/safety defect, and the
booking carries no money movement, so it does not rise to blocking.
**Suggested fix:** optional — accept an `Idempotency-Key` header on POST bookings for true
double-submit safety beyond the overlap case. **Ref:** EDGE-1 / NFR-2

## Verdict
**pass** — This is the pivotal story and the golden-race (§M+3.1) design is correct, complete, and
covered by mandatory real parallel-transaction tests on provider and room. The DB constraint — not app
logic — is the sole correctness authority (no TOCTOU), adjacency and terminal-status semantics are
pinned, horizon/lead is server-time evaluated, and `mother_id` is session-derived with RLS. Sensitivity
`false` is correct: a mother's own appointment metadata scoped by §3, no money movement here (the fee is
us_cancel_reschedule's signal and billing/payments own the charge), no credentials, no new public auth
surface, no authz-model change. Advancing to dev.
