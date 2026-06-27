---
story_id: us_add_wallet
title: Add card-on-file (wallet)
status: needs-design
phase: "§4 — Onboarding & profiles"
side: customer
service: payments
entities_touched: [WALLETS, AUDIT_LOG]
state_machines_touched: []
complexity: medium
blocked_on: stack
created_at: 2026-06-26
epic: epic_wallet_payments
derived_from: [C9, C10]
---

# Add card-on-file (wallet)

## User Story
As a **mother** (customer, self-service), I want to add a payment card to my account, so that my
visits can be auto-charged at close without my having to enter card details each time — knowing my
raw card number is never stored on Nanuna's servers.

## Context & Business Value
The wallet is the tokenized card-on-file that settlement auto-charges at visit close (§4, §10,
§M+1). It is part of mother onboarding: signup mints the `mother_id` tenant root, and adding a card
creates her `WALLETS` row so the visit can settle later (§4). Critically, this story sets the **PCI
boundary** — raw card data (PAN) never touches Nanuna servers; only an opaque `processor_token`
plus display-safe `card_brand` and `card_last4` are persisted in `WALLETS` (§M, §M+4). The actual
processor is undecided (§M+4), so this spec is written abstractly over any GEL-capable, tokenizing
processor.

## Acceptance Criteria

### AC-1: Mother adds a card, only an opaque token is stored
**Given** an authenticated, verified mother with no `WALLETS` row
**When** she submits her card details and the card is successfully tokenized by the external processor
**Then** a `WALLETS` row is created for her `mother_id` containing only `processor_token` (opaque), `card_brand`, and `card_last4` — **never a raw PAN, CVV, or expiry**;
**And** the card entry/tokenization happens directly against the processor (e.g. processor-hosted fields / client-side tokenization) so the raw PAN never reaches Nanuna servers (PCI, §M+4);
**And** an `AUDIT_LOG` `wallet.added` event is written (actor = the mother; card data redacted to brand + last4, never the token or PAN, §M+2);
**And** the mother sees her saved card (brand + •••• last4) on a confirmation screen.

### AC-2: One wallet per mother — adding a new card replaces the existing one
**Given** a mother who already has a `WALLETS` row (one wallet per mother, `WALLETS.mother_id` unique, §M)
**When** she adds a new card that tokenizes successfully
**Then** her single `WALLETS` row is updated in place to the new `processor_token`, `card_brand`, and `card_last4` (the prior card-on-file is replaced, not duplicated);
**And** an `AUDIT_LOG` `wallet.replaced` event is written with before/after limited to brand + last4 (§M+2);
**And** no second `WALLETS` row exists for that `mother_id`.

### AC-3: Tokenization failure stores nothing
**Given** an authenticated mother
**When** the processor declines or fails to tokenize the submitted card (invalid card, network failure, processor error)
**Then** no `WALLETS` row is created or modified;
**And** she sees a clear "we couldn't save that card" message with the ability to retry;
**And** an `AUDIT_LOG` `wallet.add_failed` event is written (actor = the mother; no card data beyond a redacted reason, §M+2).

### AC-4: A mother may only add a card to her own wallet
**Given** an authenticated mother
**When** the add/replace-card request is processed
**Then** the `WALLETS` row is scoped to the authenticated mother's id (derived from the session, never client input, §3);
**And** no request can create or mutate another mother's wallet.

### AC-5: Wallet display never exposes the processor token
**Given** a mother with a saved card
**When** she views her wallet/payment-method screen
**Then** only `card_brand` and `card_last4` are shown; the `processor_token` is treated as a sensitive credential and is never returned to the client or written to logs (§M+2, §M).

## Edge Cases & Negative Scenarios

### EDGE-1: Concurrent add-card requests for the same mother (one-wallet race)
Two add-card requests arrive simultaneously for the same mother. A DB-level unique constraint on
`WALLETS.mother_id` must ensure exactly one row exists; the requests must converge on a single
wallet (last successful tokenization wins) rather than creating two rows. *(Same "enforce at the DB,
not just app code" discipline as the §M+3 golden races, though not itself one of them.)*

### EDGE-2: Processor token stored but display fields missing
If the processor returns a token but omits brand/last4, the wallet is still saved with a neutral
placeholder for display; tokenization success (a usable token) is the source of truth, not the
cosmetic fields.

### EDGE-3: Expired or near-expired card accepted by processor
Nanuna does not store or validate expiry (PCI — it never sees it); if the processor tokenizes the
card, Nanuna treats it as on-file. Expiry-driven decline surfaces later at settlement
(`us_settle_visit`), not here.

### EDGE-4: Unverified mother attempts to add a card
A mother whose email is not yet verified is blocked from adding a card (account usable only once
verified, §4); she is prompted to verify first. No `WALLETS` row is created.

### EDGE-5: Webhook/async confirmation of tokenization
If the chosen processor confirms tokenization asynchronously (webhook) rather than synchronously,
the wallet is only marked usable once the confirmation is validated and de-duplicated. (Concrete
mechanism deferred to tech/stack; flagged so exactly-once token capture isn't forgotten.)

## Out of Scope

- **OOS-1: The visit-close charge itself** — owned by `us_settle_visit` (§10). This story only stores the card-on-file.
- **OOS-2: Refunds** — owned by `us_refund` (§10).
- **OOS-3: Multiple cards / choosing among several cards** — v1 is exactly one wallet per mother (§M); multi-card is a future enhancement.
- **OOS-4: Removing/deleting the card with no replacement** — not in v1 scope; add/replace only.

## Flat Screens

| Screen | Purpose |
|---|---|
| Add card | Processor-hosted card entry (raw PAN never reaches Nanuna); submit to tokenize |
| Card saved confirmation | Shows brand + •••• last4 of the saved card-on-file |
| Replace card prompt | Confirms replacing the existing card-on-file with a new one |
| Add-card failed | "Couldn't save that card" with a retry action |
| Verify-first notice | Prompts an unverified mother to verify her email before adding a card |

## Decisions log

### D-1: One wallet per mother (single card-on-file)
**Chosen: Exactly one card-on-file per mother; adding a new card replaces it.**

Rationale (per locked product decision): v1 keeps the wallet model simple — `WALLETS.mother_id` is
unique (§M); a mother always has at most one card-on-file. Adding a card replaces any existing one
in place.

Considered and rejected:
- Multiple saved cards with a default — more UI and selection logic; unnecessary for a single-location v1.

### D-2: PCI boundary — store only an opaque processor token
**Chosen: Only `processor_token` + `card_brand` + `card_last4` are stored; raw PAN never touches Nanuna servers.**

Rationale (per locked product decision + §M+4): card data is tokenized directly against the
processor (processor-hosted fields / client-side tokenization); Nanuna persists only the opaque
token and display-safe brand/last4. This minimizes PCI scope.

Considered and rejected:
- Storing card details server-side then tokenizing — brings raw PAN into Nanuna's PCI scope; rejected outright.

### D-3: Audit wallet add and replace
**Chosen: Every wallet add/replace/failed-add writes an `AUDIT_LOG` entry (card data redacted to brand + last4).**

Rationale (per locked product decision + §M+2): wallet/card changes are a mandatory audit event;
before/after is limited to brand + last4 — never the token or PAN.

## Open Questions for Product

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** The card-tokenization mechanism
  (processor-hosted fields vs client-side SDK), whether confirmation is synchronous or webhook-based,
  and the exact token/brand/last4 shape all depend on the processor, which is **OPEN** (§M+4). This
  story sits `blocked-on-stack` until `/sdlc-research` + `/sdlc-stack` pick a GEL-capable, tokenizing,
  PCI-friendly processor. ACs are written abstractly over a generic tokenizing processor.
- **Q-2: Card removal/management.** Whether a mother can remove her card (leaving no wallet) and what
  that means for an open visit is deferred; v1 supports add/replace only.
