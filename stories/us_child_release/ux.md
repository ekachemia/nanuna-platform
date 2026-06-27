---
story_id: us_child_release
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Release to the registered mother only

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

Reception console Childcare area (`/console/childcare/release`), role `reception_admin` or `nanuna`
(staff). This is the **release** step of the J3 *Reception visit lifecycle* spine — it closes a child's
chain of custody and triggers metering (cross-ref us_childcare_metering). The defining interaction is the
**mother PIN/QR confirm**: a child is released to the registered mother only (§M+3.5). Bilingual
Georgian + English; WCAG AA.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### Pickup / release

**Entry point:** From the in-care board / **Visit Tab** ("Release" action on an `in_care` child) or
directly via **Childcare → Release** (`/console/childcare/release`). The operator first selects the
specific child being picked up, then captures the mother's confirmation token (AC-2).

**Layout:** Two-region console screen. Left/top: the selected child's identity card (photo, name, the
caregiver currently holding custody, time in care). Right/bottom: the **mother-confirmation capture**
panel — the heart of this screen.

**Components:**

- **Child context card:** child photo + name, assigned Nanuna, `check_in_at` and elapsed-time display.
  Read-only; confirms the operator is releasing the right child before any token is entered.
- **Mother-confirmation capture** — a tabbed/segmented control with two equivalent methods (D-1):
  - **Scan QR** (default if a scanner/camera is available): live camera viewfinder; the mother shows the
    QR generated in her app. On a detected code the field auto-fills and validation fires.
  - **Enter PIN**: numeric PIN entry (large touch-friendly keypad for a desk tablet) the mother reads
    from her app. Manual fallback when scanning isn't possible.
- **"Release to mother" primary button** — disabled until a token is captured; on press the token is
  validated against the child's registered `mother_id` server-side (AC-2). Reception cannot release
  without a captured token (AC-3) — there is no "release anyway" control.
- Each `in_care` child of the mother is releasable independently (AC-5); releasing one does not touch the
  others.

**Copy / Labels:**

- Title: "Release child" / "ბავშვის გათავისუფლება".
- Panel heading: "Confirm with mother" / "დაადასტურეთ დედასთან".
- Tabs: "Scan QR" / "QR სკანირება" · "Enter PIN" / "PIN შეყვანა".
- Helper: "Ask the mother to open her app and show her pickup code." /
  "სთხოვეთ დედას გახსნას აპლიკაცია და აჩვენოს კოდი."
- Button: "Release to {mother name}" / "გათავისუფლება — {mother name}".
- Reassurance under button: "A child is released only with the registered mother's confirmation." /
  "ბავშვი თავისუფლდება მხოლოდ რეგისტრირებული დედის დადასტურებით."

**Empty / error states:**

- No `in_care` record for the selected child / already released (EDGE-3) → neutral "already released"
  state (see below), not an error.
- Camera unavailable / permission denied → automatically falls back to the **Enter PIN** tab with a brief
  notice; release path is never blocked by a missing scanner.
- Invalid / expired / reused token (EDGE-4) and wrong-mother token (EDGE-1) → routes to the
  **Confirmation-mismatch block** below; the child stays `in_care`.

### Confirmation-mismatch block

**Entry point:** Shown when the captured PIN/QR does not validate against the registered `mother_id` for
this child — wrong mother/child (AC-3, EDGE-1) or expired/reused token (EDGE-4). The custody record stays
`in_care`; no `check_out_at` is written.

**Layout:** Inline alert panel within the Pickup/release screen (keeps the child context visible) rather
than a separate page, so the operator can immediately re-capture a correct token.

**Components:**

- Warning icon + clear refusal heading.
- Explanation distinguishing the two refusal reasons in plain language without leaking *whose* token it
  was (security: do not confirm another mother's identity): a single neutral "this confirmation isn't
  valid for this child" message covers wrong-mother, wrong-child, and expired/reused.
- Actions: "Try again" (clears the field, returns focus to the capture method) — the attempt is audited
  server-side (EDGE-1, §M+2); no operator-override release control exists in v1 (Q-2).

**Copy / Labels:**

- Heading: "Can't release this child" / "ვერ ვათავისუფლებთ ამ ბავშვს".
- Body: "This confirmation isn't valid for this child. Ask the registered mother to show her current
  pickup code." / "ეს დადასტურება არ ვარგა ამ ბავშვისთვის. სთხოვეთ რეგისტრირებულ დედას აჩვენოს მიმდინარე
  კოდი."
- Action: "Try again" / "თავიდან ცდა".

**Empty / error states:** This screen *is* the refusal state; it never appears on a valid token. It must
not reveal the correct PIN, the registered mother's name, or whether the token belonged to a real other mother.

### Release confirmation

**Entry point:** Terminal success after a valid mother confirmation — the record is `released`,
`check_out_at` stamped, and metering is triggered (AC-1, AC-4).

**Layout:** Confirmation card: child released, time out, and a note that the childcare charge is being
metered onto the visit.

**Components:**

- Success header.
- Summary: child name · `check_out_at` time · "released to {mother name}".
- Note: "Childcare time is being added to the visit tab." (cross-ref us_childcare_metering — the line item
  is computed and posted by metering; this screen only confirms the trigger).
- If the mother has other children still `in_care` (AC-5): a reminder line listing them with a "Release
  another" action; otherwise "Done" → back to Visit Tab / in-care board.

**Copy / Labels:**

- Heading: "Released" / "გათავისუფლდა".
- Line: "{child} released to {mother} at {time}." / "{child} გაიცა {mother}-ზე {time}-ზე."
- Metering note: "Childcare charge added to the visit." / "მოვლის საფასური დაემატა ვიზიტს."
- Still-in-care reminder: "{mother} still has {n} child(ren) in care." /
  "{mother}-ს კიდევ ჰყავს {n} ბავშვი მოვლაში."

**Empty / error states:**

- **Already released / no record (EDGE-3):** if release is attempted on an already-`released` or
  non-existent record, show a neutral "already released" variant of this screen — no second `check_out_at`,
  no duplicate audit, no error tone. Idempotent display matching EDGE-2/EDGE-3.

---

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

Cross-ref **app_map Journey J3 — Reception visit lifecycle** (pickup/release → metering step) and the
in-care board on **Childcare**.

```
[Visit Tab / In-care board] --"Release" on an in_care child--> [Pickup / release]
                                              |
                            select child (context card shown)
                                              |
                          capture mother token: Scan QR | Enter PIN
                                              |
                                   "Release to {mother}"
                                              |
                         server validates token vs child's mother_id (AC-2)
                                              |
            +---------------------------------+----------------------------------+
            | valid                           | invalid/expired/wrong-mother     | already released
            v                                 v  (AC-3, EDGE-1, EDGE-4)          v  (EDGE-2/3)
   in_care -> released, check_out_at   [Confirmation-mismatch block]    [Release confirmation
   metering triggered (AC-4)            stays in_care; audited;          (neutral "already released")]
            |                           "Try again" -> re-capture
            v
   [Release confirmation] --other children in_care? (AC-5)--> "Release another" -> [Pickup / release]
            |
            "Done" --> [Visit Tab / In-care board]
   (release unblocks visit close once all children released -> J3 close step, us_close_visit)
```

Error branches:
- **EDGE-1 wrong-mother token:** refused at validation → mismatch block; child stays in care; attempt audited.
- **EDGE-2 concurrent/double release:** exactly one request transitions the record; the second renders the
  neutral "already released" confirmation (idempotent), never a double-metering or error.
- **EDGE-4 expired/reused token:** treated as a mismatch refusal; same block screen.

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **PIN/QR capture (the core interaction):**
  - Scan tab shows a live viewfinder with an aiming frame; on detection it gives a short success haptic/tone
    + visual flash, auto-fills, then auto-validates so the operator isn't required to press scan-then-submit.
  - PIN tab uses a large numeric keypad (desk-tablet friendly); digits mask after entry is not required
    (the mother is showing it openly) but the field clears fully on a failed attempt so a stale value can't
    be reused.
  - Switching tabs preserves the selected child context; only the capture method changes.
- **Keyboard nav:** child selection and both capture methods are keyboard-operable; PIN accepts physical
  numeric input; Enter submits when a token is present. Tab order: child context → method tabs → capture
  field → Release button.
- **Loading states:** "Release to {mother}" enters a busy/disabled state during validation so a double-press
  cannot fire two releases (UX defense-in-depth for EDGE-2; the DB idempotency guard is authoritative).
- **WCAG AA:** refusal/success conveyed by icon + text, never colour alone; `role="alert"` on the
  mismatch block so it's announced immediately. Camera scan is never the *only* path — PIN entry is a
  fully equivalent accessible fallback for operators who can't use a camera. Contrast ≥ 4.5:1; visible
  focus rings; keypad buttons large enough for AA target size.
- **Bilingual:** Georgian + English on every label; viewfinder/keypad helper text localized; layout
  tolerates longer Georgian strings.
- **Privacy on refusal:** the mismatch block must never disclose the correct PIN, the registered mother's
  name, or confirm whether a presented token belonged to a different real mother — neutral wording only.

## Open Questions

<!-- carry spec OQs -->

- **Q-1 (from spec): Confirmation token TTL & single-use.** PIN/QR expiry and reuse rules are deferred to
  tech/security. UX assumes an expired/reused token routes to the mismatch block (EDGE-4) and that the PIN
  field clears on failure; exact TTL surfacing (e.g. "code expired") vs neutral wording to be settled with
  security.
- **Q-2 (from spec): Operator-override release.** Whether an emergency operator-override path exists in v1
  is an open product question; v1 default is mother-only app-confirm, so this UX ships **no** override
  control. If added later, it needs its own audited confirmation flow.
- **Q-3 (UX): Mismatch wording granularity.** Whether to distinguish "expired code" from "wrong code" to
  the operator (helps recovery) vs a single neutral message (better privacy) — leaning neutral; confirm with
  security per Q-1.

## Decisions Log

- **DL-1:** The release action has **no** unconfirmed/override path in the UI — the only primary action
  requires a captured mother token, directly enforcing AC-3 ("no other path releases a child"). There is
  deliberately no "release without confirmation" affordance.
- **DL-2:** QR scan and PIN entry are presented as **equivalent** methods (tabbed), with PIN as the
  guaranteed accessible/no-camera fallback per D-1. Scanning is convenience; PIN guarantees the flow always
  works and meets WCAG AA.
- **DL-3:** The mismatch block is **inline** (keeps child context) rather than a separate page, so the
  operator can immediately retry with a correct token without re-selecting the child.
- **DL-4:** Refusal copy is **neutral and non-disclosing** — it never names the registered mother or
  reveals the code, to avoid leaking identity/credentials at the desk. Aligns with the security-sensitive
  nature of mother-only release.
- **DL-5:** Already-released / concurrent-loser states render the success-confirmation screen in a neutral
  "already released" tone (idempotent), matching EDGE-2/EDGE-3 — not an error — so a double-tap or retry is
  never alarming.
