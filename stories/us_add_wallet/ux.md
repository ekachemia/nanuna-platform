---
story_id: us_add_wallet
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Add card-on-file (wallet)

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

This story is the Mother-app **Wallet** surface within **J1 — Mother onboarding** (Sign up →
Verification → Log in → Add child · **Add card to wallet**). All screens live under `/app/wallet`
(`auth, verified, role:mother`) per the app_map Route Map. The defining UX constraint is the **PCI
boundary**: card entry is **processor-hosted** — the raw PAN, CVV and expiry are entered into
processor-controlled fields (hosted iframe / processor SDK), never into a Nanuna-owned input, and
never reach Nanuna servers. Money is **GEL**; copy is **Georgian + English**; all screens meet
**WCAG AA**.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. -->

### Add card

**Entry point:** `/app/wallet` with no `WALLETS` row on file (first card). Reached from the Wallet
nav item or from the J1 onboarding nudge after the first child is added. An unverified mother never
lands here — she is redirected to the Verify-first notice (EDGE-4).

**Layout:** Single-column form panel centered in the Mother-app shell. A short heading and trust
line above; the **processor-hosted card field region** as the body; a primary submit action below;
a subtle PCI/trust footnote at the bottom.

**Components:**

- Heading + one-line explainer ("Add a card so visits can be charged automatically at checkout").
- **Processor-hosted card-entry region** — an embedded iframe / hosted-field block owned by the
  processor (card number, expiry, CVV). Nanuna renders only the *container*; the inputs inside are
  the processor's. Nanuna styles the container chrome (label, border, focus ring) but cannot read
  the field values. Because the processor is undecided (Q-1), the exact embed (single iframe vs.
  per-field hosted fields, sync vs. async tokenize) is a placeholder to be resolved at stack pick.
- Primary button: **Save card** (disabled until the processor reports the hosted fields are valid /
  non-empty, where the processor surface exposes that; otherwise enabled and validated on submit).
- Inline trust footnote: "Your card details go straight to our payment processor — Nanuna never
  sees or stores your full card number." (AC-1, §M+4).
- Loading/submitting state on the button (tokenization round-trip; may be async per EDGE-5).

**Copy / Labels:**

- Title: "Add a card" / "ბარათის დამატება".
- Field labels are owned by the processor frame; Nanuna provides the surrounding label "Card
  details" / "ბარათის მონაცემები".
- Submit: "Save card" / "ბარათის შენახვა".
- Trust line and PCI footnote as above (bilingual).

**Empty / error states:**

- Empty = the default first-card state (no card yet); not an error.
- Processor-side field validation errors (invalid/incomplete number, expiry, CVV) are rendered by
  the hosted field where the processor supports it; Nanuna shows a generic non-field error band if
  the tokenize call itself fails (routes the user to the **Add-card failed** screen/state, AC-3).
- The `processor_token` is never displayed and never logged (AC-5).

### Card saved confirmation

**Entry point:** Successful tokenization from **Add card** or **Replace card prompt** (AC-1 / AC-2).

**Layout:** Confirmation panel: success affirmation, the saved-card chip, and a "done / back to
wallet" action. On return visits to `/app/wallet` with a `WALLETS` row present, this is the default
wallet view (saved card + "Replace card").

**Components:**

- Success affirmation (checkmark + message).
- **Saved-card chip**: `card_brand` + "•••• " + `card_last4` only — never the token, never expiry
  (AC-1, AC-5). If the processor omitted brand/last4, show a neutral placeholder ("Card on file")
  per EDGE-2.
- "Replace card" secondary action → Replace card prompt.

**Copy / Labels:**

- Title: "Your card is saved" / "ბარათი შენახულია".
- Card chip example: "Visa •••• 4242".
- Replace action: "Replace card" / "ბარათის შეცვლა".

**Empty / error states:**

- Brand/last4 missing → neutral "Card on file" placeholder (EDGE-2), no error shown.

### Replace card prompt

**Entry point:** "Replace card" from the saved-card view when a `WALLETS` row already exists (AC-2,
one wallet per mother).

**Layout:** Confirmation step (modal or inline panel) stating that the existing card will be
replaced, followed by the same processor-hosted **Add card** entry region on confirm.

**Components:**

- Confirmation message naming the current card by brand + last4 ("This will replace your Visa ••••
  4242").
- Confirm / Cancel actions. Confirm proceeds to the processor-hosted entry; the actual replacement
  is in-place (single `WALLETS` row updated, no second row — AC-2) only after the new card
  tokenizes successfully.

**Copy / Labels:**

- Title: "Replace your card?" / "შევცვალოთ ბარათი?".
- Body: "Adding a new card replaces the one on file." / "ახალი ბარათი ჩაანაცვლებს არსებულს."
- Confirm: "Continue" / "გაგრძელება"; Cancel: "Keep current card" / "არსებულის დატოვება".

**Empty / error states:**

- If tokenization of the replacement fails, the existing card on file is **unchanged** (AC-3) and
  the user is routed to Add-card failed; messaging makes clear the old card is still active.

### Add-card failed

**Entry point:** Processor declines or errors tokenization on **Add card** or **Replace card**
(AC-3 / EDGE-3 expiry-driven declines surface at settlement, not here).

**Layout:** Error panel with a clear non-blaming message and a prominent retry action returning to
the processor-hosted entry.

**Components:**

- Error band: "We couldn't save that card."
- Redacted reason where safe (never card data, never the token — AC-3 / §M+2).
- **Retry** primary action → back to Add card entry. Cancel returns to wallet.

**Copy / Labels:**

- Title: "We couldn't save that card" / "ბარათის შენახვა ვერ მოხერხდა".
- Body: "Please check the details with your bank and try again." / "გადაამოწმეთ მონაცემები და
  სცადეთ ხელახლა."
- Retry: "Try again" / "ხელახლა ცდა".

**Empty / error states:**

- This screen *is* the error state. No `WALLETS` row was created or modified (AC-3).

### Verify-first notice

**Entry point:** An unverified mother attempts to reach `/app/wallet` / Add card (EDGE-4). This is
the shared Auth **Verify-email-first notice** screen from the app_map Public/Auth catalog
([us_mother_login, us_add_wallet]), reused here rather than a new screen.

**Layout:** Notice panel: explanation + resend-verification action + path to log in.

**Components:**

- Message that a card can be added only after email verification (§4).
- **Resend verification email** action (shared with the auth flow).
- Link back to where she can verify / log in.

**Copy / Labels:**

- Title: "Verify your email first" / "ჯერ დაადასტურეთ ელფოსტა".
- Body: "Confirm your email to add a card and use your account." / "ბარათის დასამატებლად
  დაადასტურეთ ელფოსტა."
- Action: "Resend verification email" / "ხელახლა გაგზავნა".

**Empty / error states:**

- No `WALLETS` row is created (EDGE-4); this is purely a gating notice.

---

## Flow Diagram

<!-- ASCII happy path + error branches; cross-refs app_map J1. -->

```
J1 — Mother onboarding (app_map) … Log in ─▶ [Wallet]

  /app/wallet
      │
      ├─(unverified)────────────────▶ Verify-first notice ──▶ Resend verification ──▶ (Log in)
      │                                                                                EDGE-4
      │
      ├─(no card on file)──▶ Add card ─────────────────────────────────────────┐
      │                         │ (enter card in PROCESSOR-HOSTED fields)        │
      │                         ▼                                                │
      │                   [tokenize @ processor]                                 │
      │                         │                                                │
      │              success ───┤                                                │
      │                         ▼                                                │
      │                 Card saved confirmation ◀──────────────────────────────┘
      │                  (brand + •••• last4 only)            AC-1 / AC-2
      │                         │
      │              failure ───┴──▶ Add-card failed ──▶ [Try again] ──▶ Add card
      │                                 AC-3 / §M+2
      │
      └─(card on file)──▶ Card saved confirmation ──[Replace card]──▶ Replace card prompt
                                                                          │
                                                        confirm ─────────┤
                                                                          ▼
                                                                  Add card (hosted)
                                                                          │
                                                  success ─▶ Card saved (in-place replace, AC-2)
                                                  failure ─▶ Add-card failed (old card kept, AC-3)
```

Note (EDGE-5, async tokenization): when the chosen processor confirms via webhook rather than
synchronously, the post-submit state is a short "saving…" pending view; the wallet is shown as saved
only once the confirmation is validated and de-duplicated. The concrete pending UX is deferred with
the processor choice (Q-1).

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **WCAG AA** throughout: all text and the saved-card chip meet AA contrast; error bands convey
  meaning by text + icon, not color alone; focus rings are visible on the submit/retry buttons and
  on the processor-hosted field container.
- **Processor-hosted field a11y:** the hosted iframe/field must remain in the natural tab order and
  expose accessible field labels. Since Nanuna cannot control inputs *inside* the processor frame,
  the integration choice (Q-1) must select a processor whose hosted fields are AA-accessible
  (labels, error announcement, keyboard reachable). Flagged for stack pick.
- **Keyboard navigation:** Tab order = surrounding label → processor card field(s) → Save card.
  Replace prompt: Confirm/Cancel reachable and operable by keyboard; Cancel is the default focus on
  open (non-destructive default).
- **Loading states:** Save card shows a busy/disabled state during the tokenize round-trip; for
  async (webhook) confirmation a "saving…" pending state is shown and announced to screen readers
  via an aria-live region rather than silently resolving.
- **Sensitive-data hygiene at the UI:** the `processor_token` is never rendered, never placed in the
  DOM beyond the processor's own handling, never logged client-side (AC-5).
- **Bilingual:** every label/message ships Georgian + English; numerals/amounts shown as GEL.

## Open Questions

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** Carried from spec. The concrete
  card-entry UX — single hosted iframe vs. per-field hosted fields vs. a redirect, synchronous vs.
  webhook-based tokenization confirmation (EDGE-5), and the exact brand/last4 shape — all depend on
  the processor, which is OPEN. The Add-card screen's processor-hosted field region and the async
  pending state are placeholders until `/sdlc-research` + `/sdlc-stack` choose a GEL-capable,
  tokenizing, PCI-friendly processor whose hosted fields meet WCAG AA.
- **Q-2: Card removal/management.** Whether a mother can remove her card (leaving no wallet) and the
  UX for that is deferred; v1 is add/replace only (no "remove card" affordance shown).

## Decisions Log

- **Reuse the shared Verify-email-first notice (not a new screen).** EDGE-4's gate is the same
  auth-shell notice already cataloged for [us_mother_login], so the Wallet flow links to it rather
  than introducing a wallet-specific variant. Rationale: one onboarding-verification surface, less
  divergence. Rejected: a bespoke wallet "verify first" panel.
- **Saved-card view doubles as the default `/app/wallet` for returning users.** When a `WALLETS`
  row exists, the Card saved confirmation layout (chip + "Replace card") is the resting wallet state
  rather than a separate "wallet home" screen. Rationale: one wallet per mother (D-1, AC-2) means
  there is nothing to list; a single card chip is the whole view. Rejected: a distinct wallet
  dashboard screen.
- **Processor-hosted entry container is the only Nanuna-owned part of Add card.** The card inputs
  are the processor's; Nanuna owns only the container chrome, the submit button, and the
  success/failure routing. Rationale: PCI boundary (D-2, §M+4) — Nanuna pages must never own a raw
  PAN input. Rejected: any Nanuna-rendered card-number field.
