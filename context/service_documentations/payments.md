---
service: payments
title: Payments
owned_phases:
  - "§10 — Settlement (money movement)"
status: planned
---

# Payments

## Summary
Owns the **wallet** (tokenized card-on-file), **payment** attempts at settlement (exactly-once,
retry-then-flag), **refunds** (post-settlement), and the **payment-processor integration**. Card
data never lands here in raw form — only an opaque `processor_token` (PCI: raw PAN never touches
Nanuna servers, §M+4). It does **not** decide the amount (→ billing); it charges what billing
finalizes (§10, §M+1). The defining invariant is **exactly-once settlement** (§M+3.4): the wallet is
charged exactly once per visit even under retries, with the idempotency key derived from the visit
and processor webhooks validated + de-duplicated.

> ⚠️ **Processor undecided / blocked-on-stack.** The external payment processor is an **OPEN**
> decision (§M+4) — it must support **GEL** and **card-on-file tokenization** (store only an opaque
> token). All payments stories sit `blocked-on-stack` and are specified abstractly over a generic
> tokenizing processor until `/sdlc-research` + `/sdlc-stack` pick one.

## Entities owned (this service is source-of-truth)

- `WALLETS`
- `PAYMENTS`
- `REFUNDS`

## Entities read from other services

- `VISITS` (billing) — the amount to charge (`total_gel`) and visit status at settlement
- `USERS` (identity) — a wallet belongs to a mother (`mother_id` spine)

## Workflows supported

<!-- auto-managed: append-only -->
- Add card-on-file: tokenize a mother's card directly against the processor; store only `processor_token` + `card_brand` + `card_last4`; one wallet per mother; audited add/replace (us_add_wallet)
- Settle a visit exactly-once: at visit close, charge the wallet for `VISITS.total_gel` once under a visit-derived idempotency key; retry-then-flag to `payment_pending`; webhooks validated + de-duplicated; never blocks child release (us_settle_visit, §M+3.4)
- Issue a refund post-settlement: full or partial reversal of a settled charge to the card; `REFUNDS` row linked to the payment; operator-only; audited (us_refund)
- Reconciliation view: read-only list of `PAYMENTS`/`REFUNDS` with date/status filters and daily totals; no money movement (us_payment_reconciliation)

## Related epics

<!-- auto-managed: append-only -->
- epic_wallet_payments
- us_add_wallet
- us_settle_visit
- us_refund
- us_payment_reconciliation

## Public API surface

```
POST /v1/payments/wallet            # add/replace card-on-file (stores only opaque processor_token + brand + last4)
GET  /v1/payments/wallet            # mother's saved card display (brand + last4 only; never the token)
POST /v1/payments/visits/:id/settle # charge the wallet for a visit total, exactly-once (visit-derived idempotency key)
POST /v1/payments/webhooks          # processor charge/refund callbacks — validated + de-duplicated
POST /v1/payments/payments/:id/refund   # full/partial refund of a settled charge (reception_admin/admin only)
GET  /v1/payments/reconciliation    # read-only PAYMENTS/REFUNDS list + daily totals (reception_admin/admin only)
```

Brief notes: raw PAN/CVV/expiry never reach Nanuna servers (PCI, §M+4) — tokenization is
processor-hosted/client-side. `WALLETS.mother_id` is unique (one wallet per mother). `PAYMENTS`
carries a unique `idempotency_key` derived from the visit (§M+3.4). Money is **GEL** (§M+1). Every
wallet change and every payment/refund attempt writes `AUDIT_LOG` with card data redacted (§M+2).
Wallet/charge/refund APIs scope to the authenticated mother's id from the session (§3); refund +
reconciliation are operator-only.

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `payments.visit.settled` | Wallet charged successfully at visit close | `visit_id`, `payment_id`, `amount_gel` |
| `payments.payment.failed` | A charge attempt failed (drives retry-then-flag) | `visit_id`, `payment_id`, `attempt_count`, `reason` |
| `payments.refund.issued` | A refund was issued against a settled charge | `refund_id`, `payment_id`, `amount_gel` |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| `billing.visit.closed` | billing | Trigger exactly-once settlement: charge the wallet for the finalized `total_gel` (§M+3.4) |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: payments
- Note: external **payment processor** integration is TBD — must support GEL + card tokenization
  (opaque token only); resolve via /sdlc-research then /sdlc-stack (§M+4).
