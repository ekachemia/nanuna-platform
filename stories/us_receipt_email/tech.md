---
story_id: us_receipt_email
status: draft
author: tech-architect
created: 2026-06-26
services:
  - notifications
sensitivity: false
verdict: ready
complexity: small
services_modified: [notifications]
services_read: [billing, payments, identity]
service_description_review_needed: yes
---

# Tech Design — Settlement receipt email

## Summary

On the in-process **`billing.visit.settled`** event, the `notifications` module renders an
**itemized, VAT-inclusive receipt** in **GEL (₾)** and emails it via the **Resend + React Email**
client introduced by `us_booking_confirmation_email`. `billing.visit.settled` genuinely exists in MVP:
per the approved §10 refinement and `us_close_visit` D-4, the MVP has **no in-app payment** — the
mother pays at the desk and `reception_admin` **marks the visit paid**, moving it `closed → settled`
and emitting `billing.visit.settled` `{ visit_id, mother_id, total_gel, payment_method, idempotency_key }`.
The receipt fires on **settlement, not close** — a visit that is `closed` but not yet paid sends no
receipt. **Wave 2** replaces the desk mark-paid with wallet auto-charge but emits the **same**
`billing.visit.settled` on the **same** `closed → settled` transition, so this handler is unchanged
(`payment_method` flips `desk → wallet`). It records a **`NOTIFICATIONS`** row (`kind =
settlement_receipt`), idempotent via a unique `dedupe_key = 'settlement_receipt:<visit_id>'` so the
at-least-once event never double-sends — mirroring the exactly-once discipline §M+3.4 applies to the
settlement itself (AC-5).

The receipt groups non-voided `LINE_ITEMS` by `type ∈ {service, childcare, cafe, retail}`,
**excludes voided items** (`voided_at IS NOT NULL`, AC-3). All money is stored as **integer minor
units (TETRI)** — `VISITS.total_gel`/`LINE_ITEMS.amount_gel` are integers where ₾50.00 is `5000`
(§M+1, `us_close_visit` D-3, `us_post_charges`). The receipt therefore **formats tetri → GEL for
display** — `value / 100`, two decimals, `₾` symbol (BLOCKING FIX F-1: rendering the integer verbatim
overstated every amount 100×). The authoritative *value* still comes from billing and is **never
recomputed** (OOS-1) — only the *format* transforms. The recipient address is **owner-authoritative**:
it is read from identity by the visit's `mother_id` (BLOCKING FIX F-2 — never trusted from an
event-supplied `to_email`, which billing does not even hold). The receipt **reads back the
settled `VISITS` + non-voided `LINE_ITEMS`** from billing (the snapshot is authoritative).
Receipt delivery is fully decoupled: a send failure records `status=failed` and **never reverses
settlement** (§10, AC-4).

## Proposed Approach

- **Handler (BLOCKING FIX F-2):** `@OnEvent('billing.visit.settled')` receives
  `{ visit_id, mother_id, total_gel, payment_method, idempotency_key }` (the event `us_close_visit`
  emits on the `closed → settled` transition; note it carries **`mother_id`, not `to_email`** —
  billing does not hold the address). MVP = desk mark-paid (`payment_method='desk'`); **Wave 2** wallet
  auto-charge (`payment_method='wallet'`) emits the **same** event, so this handler is unchanged.
- **Idempotent record:** `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` a `NOTIFICATIONS` row
  `{ kind:'settlement_receipt', dedupe_key:'settlement_receipt:'+visit_id, mother_id,
  status:'queued' }` (`to_email` filled after the owner-authoritative read-back below). If no-op ⇒
  duplicate event, stop (AC-5 / EDGE-3).
- **Owner-authoritative recipient (BLOCKING FIX F-2/F-3):** read `to_email` from **identity
  `public.users` by the visit's `mother_id`** (`SELECT email FROM users WHERE id = visit.mother_id`)
  — never from the event. This makes the recipient authoritative (the §3 tenancy spine: scope by the
  owning mother's id) rather than event-trusted; a malformed/forged event can never address the
  wrong mother.
- **Read the settled snapshot (D-2):** read the `VISITS` row (`total_gel`, `status='settled'`,
  `payment_method`) and its **non-voided** `LINE_ITEMS`
  (`WHERE visit_id = ? AND voided_at IS NULL`) from billing (read-only). Group rows by `type`. Assert
  the summed non-voided `amount_gel` equals `VISITS.total_gel` (a render-time sanity check; on
  mismatch, log + still render the authoritative `total_gel`, since money is billing's, OOS-1).
- **Render (AC-2/AC-3) — TETRI → GEL formatting (BLOCKING FIX F-1):** bilingual (Georgian primary +
  English) React Email template: type-grouped sections (omit empty groups). Money is stored as
  **integer minor units (tetri)**; the template formats every amount as **`₾ + (tetri / 100)` to two
  decimals** via a single money formatter — e.g. `12345` tetri renders `₾123.45`, `5000` renders
  `₾50.00`. Applied to **every line `amount_gel` and the emphasized `total_gel`**. The *value* is the
  authoritative billing figure (never recomputed, OOS-1) — only the *presentation* divides by 100.
  "prices include VAT" footnote (VAT not line-itemed, §M+1). Voided items are absent (filtered out,
  AC-3).
- **Send + record:** call Resend `emails.send` (idempotency key = `dedupe_key`); on accept ⇒
  `status='sent'`, `sent_at`, write `AUDIT_LOG notification.settlement_receipt.sent` (actor=system,
  entity=NOTIFICATIONS); on reject/timeout/bounce ⇒ `status='failed'` + `failure_reason`, eligible
  for retry. The visit stays `settled` regardless (AC-4 / EDGE-2, EDGE-5).
- **Refund after settlement (EDGE-4):** out of scope — the original receipt is historical and
  unchanged; no refund notice in v1.
- **Drizzle:** no new tables — reuses `public.notifications` (created by `us_email_verification`),
  reads billing's `VISITS`/`LINE_ITEMS` and identity's `public.users` (all read-only). Reuses the
  Resend client (`us_booking_confirmation_email`).

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// Consumed in-process event = billing.visit.settled (emitted by us_close_visit on closed → settled).
// MVP: desk mark-paid (payment_method='desk'); Wave 2: wallet auto-charge (payment_method='wallet') —
// SAME event, same transition, so this handler is unchanged. Carries mother_id, NOT to_email.
export const BillingVisitSettledEvent = z.object({
  visit_id: z.string().uuid(),
  mother_id: z.string().uuid(),           // recipient is derived from this (owner-authoritative)
  total_gel: z.number().int().nonnegative(),  // integer minor units (TETRI); 5000 == ₾50.00
  payment_method: z.enum(['desk', 'wallet']), // 'desk' in MVP; 'wallet' in Wave 2
  idempotency_key: z.string(),            // 'visit:<visitId>:settle' (from us_close_visit)
});
export type BillingVisitSettledEvent = z.infer<typeof BillingVisitSettledEvent>;
// NOTE: there is deliberately NO to_email on the event — it is read back from identity by mother_id.

// Read-back shape from billing (non-voided line items only). All money is integer TETRI.
export type LineItemType = 'service' | 'childcare' | 'cafe' | 'retail';
export interface ReceiptLineItem {
  type: LineItemType;
  description: string;
  amountTetri: number;        // VAT-inclusive, integer minor units; formatted ₾ = amountTetri/100
}
export interface ReceiptModel {
  visitId: string;
  motherId: string;
  toEmail: string;            // read from public.users by visit.mother_id (owner-authoritative)
  lineItems: ReceiptLineItem[];   // grouped/labelled by type in the template; voided excluded
  totalTetri: number;             // == VISITS.total_gel (tetri); value verbatim, FORMAT divides by 100
  currency: 'GEL';
}

// Money formatter — the only place tetri becomes a ₾ string (BLOCKING FIX F-1)
export const formatGel = (tetri: number): string => `₾${(tetri / 100).toFixed(2)}`;
// e.g. formatGel(12345) === '₾123.45'; formatGel(5000) === '₾50.00'

// (NotificationRecord / NotificationKind / NotificationStatus defined in us_email_verification's contract)
```

### Invariants

- **Exactly one receipt per visit** — unique `dedupe_key = 'settlement_receipt:<visit_id>'`;
  duplicate `billing.visit.settled` events are no-ops (AC-5, EDGE-3).
- A receipt is sent on the **`billing.visit.settled`** event — i.e. on settlement (`closed → settled`),
  **not on close**. A visit that is `closed` but not yet paid sends **no** receipt; a still-`open`
  visit sends none. Same event/trigger in MVP (desk mark-paid) and Wave 2 (wallet auto-charge) (EDGE-1).
- **Voided line items (`voided_at IS NOT NULL`) are excluded** from the rendered receipt and the
  displayed total (AC-3).
- **Money is integer TETRI; the displayed amount is the authoritative `VISITS.total_gel`/`amount_gel`
  value FORMATTED as `₾ = tetri / 100`, two decimals — the value is verbatim (never recomputed,
  OOS-1), only the format transforms** (BLOCKING FIX F-1). It equals the amount settled at the desk
  (MVP) / charged to the wallet (Wave 2) (AC-2).
- All amounts are GEL (₾), VAT-inclusive, VAT not line-itemed (§M+1, AC-2).
- **The recipient `to_email` is owner-authoritative** — read from `public.users` by the visit's
  `mother_id`, never from an event field (the event carries no `to_email`); §3 tenancy spine
  (BLOCKING FIX F-2/F-3).
- `NOTIFICATIONS.status` forward-only `queued → sent | failed`; retry transitions, never re-inserts
  (EDGE-2).
- A delivery failure **never** mutates the visit/payment state — settlement is owned by
  billing (AC-4, OOS-1).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.notifications` | (existing) | Created by `us_email_verification`; this story writes `settlement_receipt` rows. **No new table.** |
| `public.audit_log` | (existing) | Append `notification.settlement_receipt.sent`. |
| `VISITS` / `LINE_ITEMS` | (read-only) | billing-owned; this story reads the settled snapshot, never writes. Money is integer TETRI. |
| `public.users` | (read-only) | identity-owned; read `email` by the visit's `mother_id` for the owner-authoritative recipient (F-2). |

### New / modified columns

None — this story introduces no schema changes (it reuses `notifications` and reads billing tables).

### Indexes

Relies on existing indexes: `notifications.dedupe_key` (unique, de-dupe) and billing's
`line_items(visit_id)` for the read-back. No new indexes owned by this story.

### Migration steps

None owned by this story. Depends on:
1. `us_email_verification` — `public.notifications` + `notification_kind`/`notification_status` enums.
2. billing stories — `VISITS` + `LINE_ITEMS` (`voided_at`, `amount_gel`, `type`, `total_gel` — all
   integer TETRI) and the `billing.visit.settled` event (`us_close_visit`, emitted on `closed → settled`).
3. identity — `public.users` (`email` by `mother_id`) for the owner-authoritative recipient.
4. `us_booking_confirmation_email` — the Resend + React Email client.

## Test Charter

### Happy path
- `billing.visit.settled` for a settled visit ⇒ one `NOTIFICATIONS` row
  (`kind=settlement_receipt, status=sent, sent_at`), `AUDIT_LOG` written, Resend `emails.send`
  called with a receipt grouping non-voided line items by type. (AC-1, AC-4)
- Receipt total equals `VISITS.total_gel` (== the settled amount) **formatted in ₾**, VAT-inclusive
  with the "prices include VAT" footnote. (AC-2)

### Boundary / edge cases
- **TETRI → GEL formatting (BLOCKING FIX F-1, required):** a `VISITS.total_gel` of `12345` (tetri)
  renders **`₾123.45`** — *not* `₾12345.00`; a line `amount_gel` of `5000` renders `₾50.00`. Assert
  the rendered string equals the **correctly formatted ₾** value (`formatGel(tetri)`), explicitly
  **not** byte-equality to the stored integer. Cover the total and every line amount. (AC-2, §M+1)
- **Voided items excluded:** a visit with some `voided_at`-set line items ⇒ those rows are absent
  from the receipt and excluded from the displayed total (`WHERE voided_at IS NULL`). (AC-3)
- **Empty type group omitted:** a visit with only `service` + `cafe` items renders no childcare/retail
  sections; total still reflects only non-voided items. (AC-2/AC-3)
- **Fires on settled, not closed:** a visit that is `closed` but not yet paid emits no
  `billing.visit.settled` ⇒ **no receipt**. Only the `closed → settled` transition (desk mark-paid in
  MVP) triggers the receipt. A still-`open` visit likewise sends none. (EDGE-1)
- **Refund after settlement:** no change to the original receipt; no refund notice. (EDGE-4)

### Failure modes
- Receipt send times out / rejected ⇒ `status=failed` + `failure_reason`, eligible for retry; retry
  transitions the existing row `queued/failed → sent`, no duplicate; **visit stays settled**.
  (AC-4, EDGE-2)
- Hard bounce / invalid recipient ⇒ `status=failed` with reason; not retried indefinitely; visit
  stays settled. (EDGE-5)
- Read-back sum mismatch vs `total_gel` ⇒ logged; the authoritative `total_gel` (formatted ₾) is still
  rendered (money is billing's). (OOS-1 safeguard)

### Idempotent de-dupe (required)
- **Duplicate `billing.visit.settled`:** delivered twice ⇒ exactly one `settlement_receipt` row
  and one send; the second no-ops on `dedupe_key`. (AC-5)
- **Concurrent duplicate processing:** two handlers process the same settled event in parallel ⇒
  exactly one `NOTIFICATIONS` row inserted and exactly one send; the loser observes the conflict and
  stops. **Concurrency test with real parallel transactions** racing the same `dedupe_key`. (EDGE-3)

### Owner-authoritative recipient (BLOCKING FIX F-2/F-3, required)
- The recipient is read from `public.users` by the **visit's `mother_id`**, not from the event.
  Test: an event whose payload would (if trusted) point elsewhere still sends to the address
  belonging to the visit's owning mother; the send `to` equals `users.email WHERE id =
  visit.mother_id`. No event-supplied `to_email` is ever used (the event has no such field).

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| In-process event bus (EventEmitter2) | real | emit `billing.visit.settled` (`payment_method` `desk` in MVP, `wallet` in Wave 2 — same handler) |
| billing read (VISITS + non-voided LINE_ITEMS) | real (local `supabase db reset`) | seed a settled visit (TETRI amounts) with voided + non-voided items; assert filtering (AC-3) + formatting (F-1) |
| identity read (users.email by mother_id) | real | owner-authoritative recipient (F-2); assert `to` derived from the visit's `mother_id` |
| Resend SDK | stub / contract | assert `emails.send` with the rendered receipt (idempotency key = `dedupe_key`); don't hit Resend |
| React Email template | real (snapshot) | type grouping, **₾ = tetri/100 two-decimal formatting**, VAT footnote, bilingual + plain-text multipart |
| Postgres unique index | real | `ON CONFLICT (dedupe_key)` proves de-dupe under parallel inserts (EDGE-3) |

## Threat Model

**Sensitivity flag:** false

Rationale: internal transactional email; no credentials, cards, or tokens handled. The receipt
shows the mother her own non-secret charge data (line items + GEL total) and at most a masked card
echo (`card_last4`, already non-sensitive by design — never the PAN or processor token). The send
ledger is service-role-only. No new PII exposure or token handling beyond email.

The flag stays **false** specifically because the recipient is now **owner-authoritative** (BLOCKING
FIX F-2/F-3): `to_email` is read from `public.users` by the **visit's `mother_id`**, never from an
event field, so the mother's financial PII can only ever be sent to her own address — the
cross-tenant exposure the critic conditioned `false` on is closed. The only card data ever rendered
is `WALLETS.card_last4` (never PAN/processor token).

### Assets at risk
- Recipient email (PII); the mother's own charge/total data; `NOTIFICATIONS` ledger + audit
  integrity. (Card data is never present in raw form — at most `card_last4`.)

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Cross-tenant receipt (mother A's items to B) | low | med | Recipient is **owner-authoritative**: `to_email` read from `public.users` by the **visit's `mother_id`** (never event-supplied); read-back scoped by `visit_id`; service-role read (F-2/F-3) |
| Voided item leaking onto the receipt | low | low | `WHERE voided_at IS NULL` filter (AC-3) + test |
| Double-send under at-least-once / concurrency | med | low | `dedupe_key` unique index + `ON CONFLICT` (AC-5, EDGE-3) |
| Card PAN/token in the receipt | low | high | Only `card_last4` is ever rendered; raw PAN/token never reaches notifications (payments tokenization) |
| Delivery failure reversing settlement | low | high | Settlement state is billing-owned; this module never writes it (AC-4) |

### Controls required
- **Owner-authoritative recipient:** `to_email` read from `public.users` by the visit's `mother_id`;
  never trust an event-supplied address (no cross-tenant render) (F-2/F-3).
- Read-back scoped by `visit_id`.
- `WHERE voided_at IS NULL` on the line-item read (AC-3).
- Service-role-only `notifications`; audit records recipient + entity, no card/token values.
- Render the authoritative `total_gel`/`amount_gel` **value** verbatim (never recompute money, OOS-1);
  **format** it for display as `₾ = tetri / 100`, two decimals (F-1).

## Risks

### RISK-1 (low): Read-back vs. event-payload divergence
The receipt reads the closed/settled snapshot from billing rather than trusting the event payload
(D-2). If billing mutates the visit after close (it should not — close finalizes the total), the
read-back could differ from the charged total. Blast radius: a receipt total mismatching the charge.
Mitigation: sanity-check the sum vs `total_gel` and render the authoritative `total_gel`; refunds are
post-settlement and out of scope (EDGE-4). Non-blocking.

### RISK-2 (low): Same `billing.visit.settled` event across MVP-desk and Wave-2-wallet
The handler binds to **`billing.visit.settled`**, which `us_close_visit` emits on every
`closed → settled` transition — in MVP via desk mark-paid (`payment_method='desk'`), in Wave 2 via
wallet auto-charge (`payment_method='wallet'`). Blast radius: none on the trigger — the event and
transition are identical across waves; only `payment_method` changes (and the receipt does not depend
on it). Mitigation: no Wave 2 trigger switch is needed; the handler, read-back, formatting, and
recipient are all unchanged when wallet payment ships. Documented in D-5. Non-blocking.

## Non-Functional Requirements
- **NFR-1**: Receipt handling is async, off the settlement critical path — **settlement (mark-paid)
  never blocks on notifications** (§10, Flow 1).
- **NFR-2**: De-dupe correct under at-least-once delivery and concurrent processing (DB-enforced).
- **NFR-3**: Displayed total carries the authoritative charged `total_gel` **value** (no
  recomputation) **formatted** as `₾ = tetri / 100`, two decimals — the formatted ₾ string equals the
  formatted charged amount (NOT byte-equal to the stored integer) (BLOCKING FIX F-1).

## Dependencies
- **DEP-1**: billing publishes **`billing.visit.settled`** `{ visit_id, mother_id, total_gel,
  payment_method, idempotency_key }` on the `closed → settled` transition (`us_close_visit` D-4/D-5) —
  the trigger in both MVP (desk mark-paid, `payment_method='desk'`) and Wave 2 (wallet auto-charge,
  `payment_method='wallet'`). Same event, no Wave 2 re-anchor. The event carries **`mother_id`, not
  `to_email`**.
- **DEP-2**: billing's `VISITS` (`status`, `total_gel` — integer TETRI) + `LINE_ITEMS` (`type`,
  `description`, `amount_gel` — integer TETRI, `voided_at`) exist and are readable.
- **DEP-3**: identity's `public.users` (`email` by `id = mother_id`) is readable for the
  owner-authoritative recipient (F-2).
- **DEP-4**: `us_email_verification` created `public.notifications` + enums.
- **DEP-5**: `us_booking_confirmation_email` introduced the Resend + React Email client (reused).

## Decisions Log

### D-1: Itemized, VAT-inclusive receipt; trigger = `billing.visit.settled` (settlement, not close)
**Chosen: on `billing.visit.settled`, email an itemized receipt grouped by line-item type, VAT-inclusive `total_gel` in ₾.**
Rationale (per §10/§M+1 + `us_close_visit` D-4/D-5): §10 sends an email receipt **on settlement**;
§M+1 makes money GEL, VAT-inclusive, VAT not line-itemed. Under the approved §10 refinement,
`billing.visit.settled` genuinely exists in MVP — `us_close_visit`'s desk **mark-paid** moves the
visit `closed → settled` and emits it. The receipt therefore fires on settlement, not on close: a
`closed`-but-unpaid visit sends nothing. Wave 2's wallet auto-charge emits the **same** event on the
**same** transition, so the trigger is unchanged across waves.
Considered and rejected: consuming `billing.visit.closed` (would send a receipt before payment, and
the prior `payments.visit.settled` name had no MVP producer — both wrong); sending on the still-`open`
or `closed`-unpaid visit (wrong — EDGE-1).

### D-2: Read the settled snapshot from billing; recipient read from identity (BLOCKING FIX F-2/F-3)
**Chosen: the event identifies the visit + carries `mother_id` and the authoritative `total_gel`; line-item detail is read back (non-voided) from billing, and `to_email` is read from identity `public.users` by the visit's `mother_id` — never from the event.**
Rationale: money is billing-owned (OOS-1); a fat event would risk drift. The recipient is made
**owner-authoritative** (the §3 tenancy spine) — billing does not hold the email, and trusting
an event-supplied `to_email` would let a malformed/forged event misaddress financial PII. Reading
the address from the visit's owning mother closes that cross-tenant vector (and is why
sensitivity stays false).
Considered and rejected: `to_email` on the event (no producer holds it; event-trusted recipient —
F-2/F-3 defect); line items riding the event (couples to billing's internal shape).

### D-5: One event across waves — no Wave 2 trigger switch
**Chosen: consume `billing.visit.settled` in both MVP (desk mark-paid) and Wave 2 (wallet auto-charge); the producer of the `closed → settled` transition swaps, the event does not.**
Rationale: `us_close_visit` D-5 emits the **same** `billing.visit.settled` whether the settlement came
from the desk mark-paid (MVP) or wallet auto-charge (Wave 2). This consumer binds once and never
re-anchors; `payment_method` distinguishes the source but the receipt does not depend on it (RISK-2).
Considered and rejected: a separate Wave 2 event name (`payments.visit.settled`) that would force a
trigger switch and split one settlement concept across two event names.

### D-6: Money is integer TETRI; format tetri → GEL for display (BLOCKING FIX F-1)
**Chosen: source the authoritative integer-tetri value from billing (never recompute), and FORMAT it for display as `₾ = tetri / 100`, two decimals, via a single `formatGel` helper — applied to the total and every line amount.**
Rationale (per §M+1, `us_close_visit` D-3, `us_post_charges`): all money is integer minor units
(tetri); `5000` means ₾50.00. The original design rendered the integer "verbatim, two-decimal",
overstating every amount 100× (e.g. `₾5000.00` for a ₾50 charge) — and its charter test asserted the
bug. The fix separates **no-recompute** (the value stays billing's, correct) from **no-format**
(wrong — tetri→GEL is presentation, not recomputation). The charter now asserts the **formatted ₾
string** (`12345 → "₾123.45"`), not byte-equality to the stored integer.
Considered and rejected: render the integer verbatim (the defect); store money as decimals (violates
§M+1 / the locked billing contracts — float money error).

### D-3: Idempotency keying
**Chosen: unique `dedupe_key = 'settlement_receipt:<visit_id>'`.**
Rationale (per locked architecture): one receipt per visit even under at-least-once delivery,
mirroring §M+3.4 exactly-once on the charge. DB-enforced via unique index + `ON CONFLICT`.
Considered and rejected: app-level dedupe (races, EDGE-3).

### D-4: Sensitivity = false
**Chosen: non-sensitive.**
Rationale (per locked architecture): no tokens/credentials; only the mother's own charge data + at
most `card_last4` (never the PAN/processor token). Service-role-only ledger; no new PII exposure
beyond email.

## Challenges back to BA
(none — verdict: ready. Blocking findings resolved: F-1 money formats tetri → GEL (`₾ = tetri/100`),
F-2 consumes **`billing.visit.settled`** — which now genuinely exists in MVP via `us_close_visit`'s
desk mark-paid — with an owner-authoritative recipient read from identity. Carried, non-blocking: Q-2
settled-event publisher = `billing.visit.settled` from `us_close_visit` on `closed → settled`, the
same in MVP (desk) and Wave 2 (wallet) (D-5/RISK-2); Q-3 VAT-inclusive total + footnote (no separate
VAT line, per §M+1); childcare metered-minutes display deferred to UX polish.)
