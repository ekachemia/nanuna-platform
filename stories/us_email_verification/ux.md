---
story_id: us_email_verification
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Send account verification email

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- EVENT-DRIVEN / NON-INTERACTIVE: no app screen. The UX surface is the rendered email itself
     (System / Transactional in ux/app_map.md). Stack: Resend + React Email. -->

## Screen Inventory

There are **no navigable app screens** for this story. The two surfaces below are a rendered
transactional **email** (the only mother-facing artifact) and an internal status row.

### Verification email (rendered)

**Entry point:** Not a route. Emitted by the `notifications` service when it consumes
`identity.user.signed_up` (AC-1) and on a resend trigger (AC-5). Delivered to the mother's inbox via
Resend; templated with React Email.

**Layout:**
- **Header band** — Nanuna wordmark/logo (PNG, hosted absolute URL), centered, on brand background.
- **Body block** — single column, max-width ~600px: greeting → one-line purpose → primary CTA → expiry note → fallback raw link.
- **CTA button** — one prominent "Verify my email" button (the only action). Bulletproof button (table/VML) so it renders in Outlook.
- **Footer** — sender identity, "you received this because you signed up", support contact, no unsubscribe (transactional, exempt).

**Components:**
- Logo image (with `alt`).
- Single-column container, bulletproof CTA button.
- Plain-text fallback link rendered below the button ("If the button doesn't work, paste this URL…").
- Expiry/security micro-copy ("This link expires in 24 hours and can be used once").

**Copy / Labels:** (Georgian primary + English fallback per localization note)
- Subject (ka): „დაადასტურეთ თქვენი ელფოსტა — Nanuna" · (en): "Verify your email — Nanuna"
- Body greeting: „გამარჯობა," / "Hi,"
- Purpose: „დააჭირეთ ღილაკს ანგარიშის გასააქტიურებლად." / "Tap the button to activate your account."
- CTA: „ელფოსტის დადასტურება" / "Verify my email"
- Expiry: „ბმული მოქმედებს 24 საათი და მხოლოდ ერთხელ." / "This link is valid for 24 hours and single-use."
- Fallback line + footer support address.

**Empty / error states:**
- This is a one-shot email; no in-email states.
- The link target's success/expired/invalid/already-verified states are **out of scope** here (owned by `us_mother_signup` AC-2 / EDGE-3, rendered as Public/Auth "Verification result" screens — OOS-2).
- Send failure surfaces only on the internal indicator below (AC-3), never inside the email.

### Send-status indicator (internal)

**Entry point:** Not mother-facing. The `NOTIFICATIONS` row (`kind = email_verification`,
`status ∈ {queued, sent, failed}`, `sent_at`) for support/operator visibility (AC-2/AC-3). No
dedicated v1 admin screen — exposed via the shared internal Send-status indicator in app_map's
System/Transactional section.

**Layout / Components / Copy:** status chip (queued / sent / failed) + recipient + timestamp + bounce reason where available (EDGE-2). Display only.

**Empty / error states:** `failed` shown with reason for retry visibility; never blocks or alters the account's unverified state (AC-3).

---

## Flow Diagram

<!-- Cross-refs ux/app_map.md Journey J1 (Mother onboarding). This story is the *Verification email* node in J1. -->

```
J1 — Mother onboarding (app_map)
  [Sign up screen] --(identity: user.signed_up event)-->
                                                  │
                                                  ▼
                              ┌──────────────────────────────────┐
                              │  notifications: consume event     │
                              │  (idempotent per user/token AC-4) │
                              └──────────────────────────────────┘
                                                  │
                       already sent for token? ───┤── yes ──> NO-OP (no 2nd email)  [AC-4 / EDGE-3]
                                                  │ no
                                                  ▼
                        render Verification email (React Email)
                        insert NOTIFICATIONS row (status=queued)
                                                  │
                                                  ▼
                              submit to provider (Resend)
                                 ┌────────────────┴────────────────┐
                            accepted                            rejected/timeout
                                 │                                   │
                                 ▼                                   ▼
              status=sent, sent_at  +  AUDIT_LOG          status=failed (+bounce reason)
              [AC-2]                                       eligible for retry; account stays
                                 │                          unverified  [AC-3 / EDGE-1,2]
                                 ▼
            mother opens email --> taps CTA --> /verify/:token
            (landing = us_mother_signup, OUT OF SCOPE here — J1 "Verification success")

  Resend path: us_mother_signup re-issues fresh token --> re-enqueue -->
               NEW NOTIFICATIONS row + NEW email  [AC-5]
```

## Interaction Details

- The only interaction is the single CTA tap, which leaves the email for `/verify/:token` (handled by `us_mother_signup`).
- Email-client constraints: inline all CSS (React Email handles this), table-based layout, ~600px max width, no external CSS/JS, no web fonts (system font stack), dark-mode-safe colors. Bulletproof button for Outlook/Windows.
- Accessibility: meaningful `alt` on the logo; semantic single-column reading order; sufficient contrast on the CTA; full **plain-text multipart fallback** including the raw verify URL so non-HTML and screen-reader clients still work.
- Localization: Georgian primary with English fallback in the same email (v1 keeps both inline; per-recipient locale selection deferred — see Open Questions). Georgian glyphs require a Unicode-safe encoding (UTF-8) in both HTML and text parts.
- Security: never render the raw token in logs/audit in cleartext (AC-2, §M+2); the token appears only inside the email link delivered to the recipient.

## Open Questions

- **Q-1 (carried from spec):** Transactional email provider was undecided in spec (§M+4); the stack has since selected **Resend + React Email** — from-address, bounce/webhook handling, and retry policy to be finalized in tech.
- **Q-2 (carried from spec):** Retry policy and failure escalation for `status = failed` (count, window, operator alert) — deferred to tech/stack.
- **Q-UX-1:** Bilingual presentation — single email containing both Georgian and English, vs. a single chosen locale per recipient. Spec/PRD imply both in v1; confirm with product whether a locale preference exists at signup.
- **Q-UX-2:** Is there a dedicated internal admin view for the Send-status indicator in v1, or is `NOTIFICATIONS` inspected directly (DB/support tooling) only?

## Decisions Log

- **DL-1:** No app screen authored — this is a System/Transactional surface in `ux/app_map.md`. The UX deliverable is the rendered email design, consistent with the story's `side: system`.
- **DL-2:** Email modeled as one header / one-CTA body / footer, single column ≤600px, to satisfy broad email-client support (incl. Outlook) — aligns with the Resend + React Email stack.
- **DL-3:** Bilingual (Georgian primary, English fallback) inline, plus a plain-text multipart alternative for accessibility and deliverability. Per-recipient locale selection left as an open question.
- **DL-4:** All link-target result states (success/expired/invalid/already-verified) are intentionally excluded — they belong to `us_mother_signup` (OOS-2) and live as Public/Auth screens in app_map.
