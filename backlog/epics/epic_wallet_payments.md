---
epic_id: epic_wallet_payments
title: Wallet & Payments
status: ready-for-ba
derived_from: [C9, C10]
service: payments
source: from_prd.md
created: 2026-06-26
---

# Epic: Wallet & Payments

## Theme

Money movement: the tokenized **card-on-file wallet**, **exactly-once settlement** at visit close
(retry-then-flag to `payment_pending`, §10, §M+3.4), and post-settlement **refunds**. Card data
never lands raw here — only an opaque processor token. Billing decides the amount; payments
collects it.

> ⚠️ **Open dependency:** the **payment processor is undecided** (§M+4). `us_add_wallet` and
> `us_settle_visit` are expected to sit `blocked-on-stack` until `/sdlc-research` + `/sdlc-stack`
> pick a GEL-capable, tokenizing processor.

## Proposed stories

### us_add_wallet — Add card-on-file (wallet)
Mother adds a payment card, stored as an opaque processor token (PCI: no raw PAN on Nanuna servers).
- **Phase:** §4 Onboarding · **Role:** mother · **Entities:** `WALLETS` · **Service:** payments (→ processor) · **Confidence:** High *(blocked-on-stack)*

### us_settle_visit — Settle a visit (exactly-once)
On visit close, charge the wallet for the total exactly once, even under retries; on repeated failure mark the visit `payment_pending` for reception (never blocks child release) (§M+3.4).
- **Phase:** §10 Settlement · **Role:** system · **Entities:** `PAYMENTS`, `VISITS` · **Service:** payments (→ billing) · **Confidence:** High *(blocked-on-stack)*

### us_refund — Issue a refund post-settlement
`reception_admin`/admin reverses a settled charge to the card; audited.
- **Phase:** §10 Settlement · **Role:** reception_admin · **Entities:** `REFUNDS`, `PAYMENTS` · **Service:** payments · **Confidence:** Medium

### us_payment_reconciliation — Reconciliation view
`reception_admin` views payment attempts/outcomes to reconcile the day's takings.
- **Phase:** §10 Settlement · **Role:** reception_admin · **Entities:** `PAYMENTS` · **Service:** payments · **Confidence:** Low

## Logic of combination

`us_add_wallet` + `us_settle_visit` + `us_payment_reconciliation` realize **C9 — Wallet &
settlement**; `us_refund` realizes the refund half of **C10**. Grouped around `WALLETS`/`PAYMENTS`/
`REFUNDS` and the PCI/processor boundary. The exactly-once settlement golden race (§M+3.4) is the
defining invariant. The whole epic is gated on the processor decision.
