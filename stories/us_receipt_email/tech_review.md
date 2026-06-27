---
story_id: us_receipt_email
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: false
---

# Independent design review — Settlement receipt email (re-review)

Re-review of the amended design after the prior **block** (F-1: money stored in integer tetri but
rendered "verbatim / byte-equal" ⇒ 100x-wrong receipt; F-2: consumed `payments.visit.settled` event
had no MVP producer and its `to_email` field had no source).

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 | yes — `@OnEvent('billing.visit.settled')` → record + owner-authoritative read-back + send | yes — Happy path "one NOTIFICATIONS row, AUDIT_LOG, Resend called" | ok |
| AC-2 | yes — groups non-voided by type; **`formatGel(tetri)=₾(tetri/100).toFixed(2)`** on total + every line; VAT-inclusive | yes — Boundary "12345 ⇒ ₾123.45, 5000 ⇒ ₾50.00; assert formatted ₾ string, not byte-equality" | ok (money bug fixed) |
| AC-3 | yes — `WHERE voided_at IS NULL` filter | yes — Boundary "voided items excluded from rows + total" | ok |
| AC-4 | yes — `sent`/`failed`; visit never reversed | yes — Failure modes "stays settled regardless" | ok |
| AC-5 | yes — `dedupe_key='settlement_receipt:<visit_id>'` ON CONFLICT | yes — Idempotent "delivered twice ⇒ one receipt" | ok |
| EDGE-1 | yes — fires on `closed → settled` only; `closed`-unpaid / still-`open` ⇒ no receipt | yes — Boundary "closed-but-unpaid ⇒ no receipt; only settled fires" | ok |
| EDGE-2 | yes — failed + retry transitions row; visit stays settled | yes — Failure modes "send timeout ⇒ failed; stays settled" | ok |
| EDGE-3 | yes — concurrent dup, ON CONFLICT loser stops | yes — "Concurrency test with real parallel transactions" | ok |
| EDGE-4 | yes — post-settlement refund OOS, original receipt unchanged | yes — Boundary "refund after settlement ⇒ no change" | ok |
| EDGE-5 | yes — hard bounce ⇒ failed + reason, not retried forever | yes — Failure modes EDGE-5 | ok |

## Findings

### F-1 (RESOLVED — was blocking) — tetri → GEL display formatting now correct
The prior money-unit defect is **closed** (D-6). The contract now types money as integer minor units
(`total_gel: z.number().int().nonnegative()`, `amountTetri: number`) with an explicit tetri note, and
the design separates **no-recompute** (the value stays billing's authoritative figure, OOS-1) from
**format** (tetri→GEL is presentation): a single `formatGel(tetri) = ₾${(tetri/100).toFixed(2)}`
helper is applied to the emphasized total **and every line amount**. The charter test asserts the
**formatted ₾ string** (`formatGel(12345) === '₾123.45'`, `5000 → '₾50.00'`) explicitly **not**
byte-equality to the stored integer, and covers both the total and line amounts. NFR-3 is corrected
accordingly. The 100x overstatement and the test-that-passed-on-the-bug are both gone.

### F-2 (RESOLVED — was blocking) — real settled-event producer + owner-authoritative recipient
The prior producer/recipient defect is **closed**, and I independently verified the producer exists:
- **Real producer confirmed.** `stories/us_close_visit/tech.md` genuinely emits **`billing.visit.settled`**
  in MVP on the `closed → settled` transition via the desk **mark-paid** action
  (`POST /v1/billing/visits/:id/mark-paid`), with payload `{ visit_id, mother_id, total_gel,
  payment_method, idempotency_key }` (its Typed Contract `BillingVisitSettledEvent`, D-4/D-5, Test
  Charter "billing.visit.settled emitted exactly once … payment_method:'desk'"). This matches
  `business_logic.md` §10 ("MVP — desk payment … marks the visit paid … moves the visit
  `closed → settled`, emitting `billing.visit.settled`"). The consumer here binds to exactly that
  event/payload. The event carries **`mother_id`, not `to_email`** — exactly as this story assumes.
- **Owner-authoritative recipient.** `to_email` is now read from identity `public.users` by the
  **visit's `mother_id`** (`SELECT email FROM users WHERE id = visit.mother_id`), never from an
  event field (the event has none). A required charter test asserts the send `to` equals
  `users.email WHERE id = visit.mother_id` and that no event-supplied address is ever used. This is
  the §3 tenancy spine (scope by the owning mother's id) and closes the cross-tenant vector the prior
  review conditioned `false` on (D-2, F-2/F-3).
- **Wave consistency.** The handler binds once; Wave 2 wallet auto-charge emits the same
  `billing.visit.settled` on the same transition (`payment_method` flips `desk → wallet`), confirmed
  by `us_close_visit` D-5 — no Wave 2 re-anchor (RISK-2). AC-1 is reachable in MVP.

### F-3 (advisory · schema safety / consistency) — read-back vs event-total divergence
The receipt reads the settled `VISITS`/non-voided `LINE_ITEMS` snapshot from billing and renders the
authoritative `total_gel`; a render-time sanity check compares the summed non-voided lines to
`total_gel` and, on mismatch, logs and still renders the authoritative `total_gel` (money is
billing's, OOS-1). Reasonable for v1; close finalizes the total, so divergence should not occur.
Carried as a documented residual (RISK-1). **Suggested fix:** none required. **Ref:** AC-2 / OOS-1

### F-4 (advisory · threat model) — sensitivity false now airtight on owner-authoritative recipient
The receipt carries the mother's financial data — the category that usually flips `sensitivity:true`
— but the flag is defensibly `false` because: no card PAN / processor token is handled (only
`card_last4`, treated non-secret by §M+1), no credentials, no authorization decision, no new
mother-facing public endpoint (leaf, service-role-only ledger; internal `GET /v1/notifications/:id`
only), and the recipient is now **owner-authoritative** so financial PII can only be sent to the
visit's owning mother. The prior conditional ("confirmed false conditional on F-2/F-3") is now
unconditional because F-2/F-3 are fixed. **Suggested fix:** none required; the design already asserts
`card_last4`-only and owner-authoritative derivation. **Ref:** §M+2, threat model

## Sensitivity check
`sensitivity: false` is **confirmed** and matches `tech.md` frontmatter. The cross-tenant exposure
that previously made `false` conditional is closed by the owner-authoritative recipient read-back;
only `card_last4` (never PAN/token) is ever rendered; the ledger is service-role-only; no new public
endpoint. No PII/money/credential/authorization vector remains that warrants `true`.

## Verdict
pass: the contract is sound and fully covered — advancing to dev. Both prior blocking findings are
resolved: (F-1) money is rendered via `formatGel(tetri)=₾(tetri/100)` on the total and every line,
with a charter test asserting the formatted ₾ string (12345→₾123.45) and not byte-equality; (F-2) the
consumed `billing.visit.settled` event genuinely exists in MVP — independently verified in
`us_close_visit/tech.md` (desk mark-paid on `closed → settled`) and `business_logic.md` §10 — and the
recipient is owner-authoritative, read from identity by the visit's `mother_id`. 0 blocking, 2
advisory (read-back/total sanity; airtight-sensitivity rationale — neither blocks). sensitivity false
is correct and confirmed.
