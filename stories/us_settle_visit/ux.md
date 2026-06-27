---
story_id: us_settle_visit
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Settle a visit (exactly-once)

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

Settlement is **largely headless** (service_mapping Flow 1): the charge runs at visit close with
**no mother-facing screen** and no dedicated route of its own. Its only UI surfaces are **outcome
states on Reception's Visit Tab** within **J3 — Reception visit lifecycle** (… Close visit →
**Settlement (exactly-once)** → Receipt email; branch: settle fails → Payment-pending alert). The
canonical hub is the **Visit Tab** (`/console/visits/:visitId`, `auth, role:reception_admin`) — this
story adds the settlement-outcome presentation there. Money is **GEL**; copy is **Georgian +
English**; **WCAG AA**.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. The first is intentionally non-visual. -->

### (system) Settlement — no mother-facing screen

**Entry point:** Triggered by billing when `reception_admin` closes a visit (close gated on all
custody released). Runs as the headless settlement process (app_map System/Transactional →
"(headless) Settlement, exactly-once charge on close, §M+3.4 — no UI").

**Layout:** None — non-navigable. Outcomes surface only in Reception's Visit Tab (below). Listed
here to make explicit that this story renders **no mother UI** and adds no mother route; the mother
learns the outcome via the settlement receipt email (owned by notifications, OOS-4).

**Components:**

- None (process). The only "output" to the UI layer is the visit's resulting status
  (`settled` / `payment_pending`) and charged total, consumed by the Visit Tab states below.

**Copy / Labels:**

- None.

**Empty / error states:**

- Failure does not produce a screen; it produces the `payment_pending` visit state surfaced on the
  Visit Tab (AC-3, AC-5). Receipt-email failure after a successful charge is invisible here and never
  rolls the charge back (EDGE-5).

### Reception: visit settled confirmation

**Entry point:** On the **Visit Tab** (`/console/visits/:visitId`) immediately after a successful
close+settlement (AC-1). This is the app_map "Settlement outcome" state on the canonical Visit Tab.

**Layout:** Outcome banner at the top of the (now read-only) Visit Tab, above the finalized line
items; shows the charged total and settled status.

**Components:**

- **Settled status badge** on the visit.
- Charged total in **GEL** (= `VISITS.total_gel`), with the masked card it was charged to (brand +
  •••• last4 from the wallet — never the token, §M+2).
- Read-only finalized line-item list (post-close; no post/void actions remain).
- Quiet confirmation that the receipt email was queued (send-status is internal; no blocking UI).

**Copy / Labels:**

- Badge: "Settled" / "გადახდილია".
- Total: "Charged: ₾<amount>" / "ჩამოიჭრა: ₾<amount>".
- Card line: "Visa •••• 4242".

**Empty / error states:**

- Zero-total visit (EDGE-3): shows "Settled — ₾0.00, no charge needed" / "გადახდილია — ₾0.00,
  ჩამოჭრა საჭირო არ იყო"; no processor call was made.

### Reception: payment-pending alert

**Entry point:** On the Visit Tab when settlement fails after the bounded retry budget (AC-3) or on
the late-success reconciliation path (EDGE-2). This is the app_map "Payment-pending alert" state.

**Layout:** Prominent warning banner on the Visit Tab with resolution actions; the visit shows
`payment_pending` status. Critically, this banner does **not** block or gate child release —
release is fully decoupled (AC-3, D-3).

**Components:**

- **Payment-pending status badge** (warning, not error severity).
- Explanation that auto-charge did not succeed after retries and the visit needs manual resolution.
- Resolution actions (resolve-by-alternate-card / mark-handled-manually) — the concrete resolution
  affordances depend on the processor (Q-1) and are placeholders here; the alert itself and its
  surfacing are in scope.
- Failed `attempt_count` shown for operator context.
- Explicit reassurance copy that the child can still be released regardless of payment state.

**Copy / Labels:**

- Badge: "Payment pending" / "გადახდა მოლოდინში".
- Body: "We couldn't charge the card automatically. Resolve payment with the mother." /
  "ბარათიდან ავტომატური ჩამოჭრა ვერ მოხერხდა. მოაგვარეთ გადახდა."
- Reassurance: "The child can still be picked up — release is never blocked by payment." /
  "ბავშვის წაყვანა შესაძლებელია — გადახდა ამას არ აფერხებს."

**Empty / error states:**

- This banner is itself the failure state. If a late webhook later confirms success (EDGE-2), the
  Visit Tab flips from this alert to the settled confirmation state (`payment_pending → settled`)
  without a second charge.

### Reception: no-card-on-file notice

**Entry point:** On the Visit Tab at close when the mother has no `WALLETS` row (AC-5). This is the
app_map "No-card-on-file notice" state — a specific cause of `payment_pending`.

**Layout:** Same `payment_pending` warning banner with a more specific cause line: no card was on
file, so no charge was attempted.

**Components:**

- Payment-pending badge with a "no card on file" cause line.
- Guidance to collect a card from the mother (links toward asking her to add one / handle manually).
- Same non-blocking-release reassurance as above.

**Copy / Labels:**

- Cause: "No card on file — nothing was charged." / "ბარათი არ არის — ჩამოჭრა არ მომხდარა."
- Guidance: "Ask the mother to add a card, or settle manually." / "სთხოვეთ დედას ბარათის დამატება,
  ან მოაგვარეთ ხელით."

**Empty / error states:**

- This is itself the no-card state; no charge was attempted, visit is `payment_pending` (AC-5).

---

## Flow Diagram

<!-- ASCII; this story's surfaces sit on the Visit Tab within J3. -->

```
J3 — Reception visit lifecycle (app_map) … Close visit (gated: all custody released)
        │
        ▼
  [headless Settlement, exactly-once, §M+3.4]   ← no mother UI; runs on close
        │
        ├─ no wallet on file ─────────────▶ VISITS: payment_pending
        │                                     ▼
        │                          Visit Tab: NO-CARD-ON-FILE notice   (AC-5)
        │                                     │  (child release NOT blocked, D-3)
        │
        ├─ total_gel = 0 ─────────────────▶ VISITS: settled (₾0, no processor call)  (EDGE-3)
        │                                     ▼
        │                          Visit Tab: SETTLED confirmation
        │
        ├─ charge succeeds ───────────────▶ VISITS: open → settled   (AC-1)
        │                                     ▼
        │                          Visit Tab: SETTLED confirmation ──▶ Receipt email (notifications)
        │                                                              (email fail ≠ rollback, EDGE-5)
        │
        └─ charge fails → bounded retry ──┬─ eventually succeeds ─▶ SETTLED confirmation
                                          │
                                          └─ retry budget exhausted ─▶ VISITS: payment_pending
                                                          ▼
                                               Visit Tab: PAYMENT-PENDING alert   (AC-3)
                                                          │  (child release NOT blocked, D-3)
                                                          │
                                       late webhook success (EDGE-2) ─▶ payment_pending → settled
                                                                        (no second charge, §M+3.4)
```

Exactly-once (AC-2 / EDGE-1) is enforced below the UI (visit-derived idempotency key); the Visit Tab
never offers a "charge again" button — re-close / retry resolves to the same single outcome state, so
the operator cannot trigger a double-charge from the UI.

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **WCAG AA:** the settled badge, payment-pending warning, and no-card notice all meet AA contrast
  and signal status by **icon + text**, not color alone (a warning is not communicated by amber
  fill only).
- **Status is announced, not just shown:** when the Visit Tab outcome resolves after close, the
  outcome banner is exposed via an aria-live region so a screen-reader operator hears
  "Settled, ₾X charged" or "Payment pending — resolve with the mother."
- **No double-charge affordance:** there is deliberately **no** "retry charge" / "charge now" button
  on the settled or pending banners that could issue a second processor call; resolution actions are
  framed as alternate-card / manual handling, consistent with exactly-once (AC-2).
- **Decoupled release:** nothing in these banners disables or gates the Childcare release controls;
  the reassurance copy is permanent, not dismissible, on the pending/no-card states (D-3, AC-3).
- **Keyboard navigation:** banner actions are reachable in normal tab order on the Visit Tab; the
  read-only settled view exposes no focus traps.
- **Loading state:** while a close+settle is resolving (esp. async webhook confirmation, AC-4), the
  visit shows a transient "settling…" state announced via aria-live; it resolves to one of the four
  outcome states above.
- **Bilingual + GEL:** all badges/messages ship Georgian + English; all amounts shown as ₾ GEL.

## Open Questions

- **Q-1 (blocked-on-stack): Payment processor undecided (§M+4).** Carried from spec. The concrete
  payment-pending **resolution affordances** (e.g. charge an alternate card vs. mark settled-manually),
  the "settling…" pending presentation for webhook-confirmed processors (AC-4), and the decline
  taxonomy shown to the operator all depend on the processor, which is OPEN. These are placeholders
  until `/sdlc-research` + `/sdlc-stack` pick a GEL-capable, tokenizing processor with a documented
  idempotency + webhook story.
- **Q-2: Retry budget + backoff values.** The exact retry count/timing before the visit flips to
  `payment_pending` (and thus how long the "settling…" state can persist) is deferred to tech/stack
  once processor behavior is known.

## Decisions Log

- **No new screens or routes — outcomes render as states on the existing Visit Tab.** All four
  surfaces are settlement-outcome states on the canonical Visit Tab (`/console/visits/:visitId`),
  matching the app_map merge that folds settlement outcome into the Visit Tab. Rationale: settlement
  is headless (Flow 1); the operator's mental model is "I closed the visit, what happened?" — a state
  on the tab, not a separate screen. Rejected: a standalone settlement/payment screen.
- **No mother-facing settlement UI.** The mother learns the outcome via the receipt email
  (notifications, OOS-4), not a screen in this story. Rationale: settlement runs server-side at close;
  the mother is not in a session at that moment. Rejected: a mother "payment in progress" screen.
- **No UI affordance that can issue a second charge.** The settled/pending banners deliberately omit
  any "charge again" control; resolution is alternate-card / manual only. Rationale: exactly-once
  (D-1, AC-2, §M+3.4) must hold against operator clicks, not just retries. Rejected: a retry-charge
  button on the pending alert.
- **Release reassurance is persistent on pending/no-card states.** The "child release is never
  blocked" copy is fixed, not a dismissible toast. Rationale: safety-over-billing is a hard product
  invariant (D-3, §10) and the operator must never infer otherwise from a payment warning. Rejected:
  a one-time dismissible hint.
