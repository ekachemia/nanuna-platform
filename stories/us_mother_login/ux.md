---
story_id: us_mother_login
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Mother login, session & password reset

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

This story owns the **Public / Auth shell** login + reset surface — part of **J1 — Mother
onboarding** (Sign up → *Verification email* → Verification success → **Log in** → add child / add
card) and the recurring re-entry path into the Mother app thereafter. All screens are
unauthenticated (Route Map: `/login`, `/forgot`, `/reset/:token`, no guard) and render bilingually
(Georgian + English) at WCAG AA. The session issued on success establishes the `mother_id` principal
that `us_role_access_control` later enforces every authed route against.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### Login form

**Entry point:** Route `/login` — from the public landing CTA, the "Log in" link on Sign up, the
verification-success screen's CTA (J1), the reset-success CTA (AC-6), and any redirect from a
guarded route the user isn't yet authenticated for (`/login?expired=1`, shared with the
Session-expired screen owned by `us_role_access_control`).

**Layout:** Single centered auth card on the Public/Auth shell — product mark, form, primary action,
secondary links. Max one column on mobile; card caps at ~`420px` on desktop.

**Components:**

- Email field (`type=email`, autocomplete `username`, trims + lowercases on submit per EDGE-4).
- Password field (`type=password`, autocomplete `current-password`, show/hide toggle).
- Primary submit button "Log in" / "შესვლა" with in-button loading spinner + disabled state during request.
- Secondary links: "Forgot password?" → `/forgot`; "Create an account" → `/signup`.
- Inline field-validation slots (empty email, malformed email, empty password) shown before submit.

**Copy / Labels:**

- Title: "Log in to Nanuna" / "შესვლა Nanuna-ში".
- Field labels: "Email" / "ელფოსტა", "Password" / "პაროლი".
- Primary: "Log in" / "შესვლა".
- Links: "Forgot password?" / "დაგავიწყდათ პაროლი?", "Create an account" / "ანგარიშის შექმნა".

**Empty / error states:**

- Empty/malformed fields → inline messages under the field; submit blocked client-side.
- Wrong credentials (AC-3) → Login error notice rendered inline above the form (see below); fields
  preserved, password cleared.
- Unverified account (AC-2) → replaced by the Verify-email-first notice.
- Locked account (AC-4 / EDGE-3) → replaced by the Account-locked notice.

### Login error notice

**Entry point:** Server rejects credentials (AC-3) — invalid email OR wrong password, deliberately
indistinguishable to avoid account enumeration.

**Layout:** Inline alert banner at the top of the Login form card (not a separate route); the form
stays visible for immediate retry.

**Components:**

- Error alert (`role="alert"`, `aria-live="assertive"`) with warning icon.
- The Login form below it, focusable for retry; password field re-focused and cleared.

**Copy / Labels:**

- "Invalid email or password." / "ელფოსტა ან პაროლი არასწორია." (generic per AC-3 — never reveals
  whether the email exists).

**Empty / error states:**

- N/A — this *is* the error state of the Login form. Repeated failures escalate to the
  Account-locked notice once the lockout counter reaches 5 (AC-4).

### Account-locked notice

**Entry point:** Login attempted while the account is in the 15-minute temporary lockout window
(AC-4); also shown for EDGE-3 where a *correct* password during the window is still refused.

**Layout:** Inline alert on the Login form card; submit button disabled while the lock message is shown.

**Components:**

- Alert (`role="alert"`) describing the temporary lock and the wait.
- Disabled "Log in" button; "Forgot password?" link remains available as an alternate path back in.

**Copy / Labels:**

- "Too many attempts. Try again in about 15 minutes." / "ძალიან ბევრი მცდელობა. სცადეთ ხელახლა
  დაახლოებით 15 წუთში."
- Helper: "Forgot your password? Reset it." / "დაგავიწყდათ პაროლი? აღადგინეთ."

**Empty / error states:**

- The notice intentionally does **not** count down a live timer (avoids implying an exact
  unlock-to-the-second guarantee); copy says "about 15 minutes". After the window, a normal login
  succeeds and the counter resets (AC-4).

### Verify-email-first notice

**Entry point:** Correct credentials submitted for an account with `email_verified_at = NULL` (AC-2).
This screen is shared with `us_add_wallet` per the Screen Catalog.

**Layout:** Inline alert on the Login form card with a prominent resend action.

**Components:**

- Alert (`role="alert"`) explaining verification is required first.
- "Resend verification email" action → `/verify/resend` (owned by `us_mother_signup`); shows a
  "sent — check your inbox" confirmation inline after click.

**Copy / Labels:**

- "Please verify your email before logging in." / "გთხოვთ, შესვლამდე დაადასტუროთ ელფოსტა."
- Action: "Resend verification email" / "ხელახლა გამოგზავნა დადასტურების ბმული".

**Empty / error states:**

- No session is issued (AC-2). After resend, the user stays on this notice with the confirmation;
  re-attempting login before verifying re-shows this notice.

### Forgot-password request

**Entry point:** Route `/forgot` — "Forgot password?" link from the Login form / Account-locked notice.

**Layout:** Centered auth card; single email field + submit; "Back to log in" link.

**Components:**

- Email field (`type=email`, autocomplete `username`, trimmed + lowercased per EDGE-4).
- Primary "Send reset link" / "ბმულის გამოგზავნა" with loading state.
- "Back to log in" / "დაბრუნება შესვლაზე" link → `/login`.

**Copy / Labels:**

- Title: "Reset your password" / "პაროლის აღდგენა".
- Helper: "Enter your email and we'll send a reset link." / "შეიყვანეთ ელფოსტა და გამოგიგზავნით
  აღდგენის ბმულს."

**Empty / error states:**

- Empty/malformed email → inline validation.
- On submit, **always** advances to the neutral Reset-link-sent confirmation regardless of whether
  the email exists (EDGE-1 — anti-enumeration).

### Reset-link-sent confirmation

**Entry point:** After submitting the Forgot-password request (any email, EDGE-1).

**Layout:** Centered auth card, confirmation message, no form.

**Components:**

- Confirmation panel (`role="status"`) with neutral copy.
- "Back to log in" link; optional "Didn't get it? Try again" → `/forgot`.

**Copy / Labels:**

- "If an account exists for that email, we've sent a reset link." / "თუ ამ ელფოსტისთვის ანგარიში
  არსებობს, აღდგენის ბმული გამოგზავნილია." (neutral per EDGE-1).

**Empty / error states:**

- None — deliberately identical for existing and non-existing accounts so the screen leaks no
  account existence.

### Set-new-password form

**Entry point:** Route `/reset/:token` — opened from the reset email link (AC-6).

**Layout:** Centered auth card; two password fields + submit. Token is read from the path, never shown.

**Components:**

- New-password field (`type=password`, autocomplete `new-password`, show/hide toggle).
- Confirm-password field; inline "passwords must match" check.
- Inline strength/length hint: minimum 8 characters (per `us_mother_signup` D-4).
- Primary "Set new password" / "ახალი პაროლის დაყენება" with loading state.

**Copy / Labels:**

- Title: "Set a new password" / "ახალი პაროლის დაყენება".
- Fields: "New password" / "ახალი პაროლი", "Confirm new password" / "გაიმეორეთ პაროლი".
- Hint: "At least 8 characters." / "მინიმუმ 8 სიმბოლო."

**Empty / error states:**

- Too short / mismatch → inline validation, submit blocked.
- Token expired/used/invalid (24h TTL, single-use, EDGE-2) → routes to the Reset-failed screen.
- On success → Reset-success screen; lockout counter cleared so the mother can log in immediately
  (AC-6).

### Reset success

**Entry point:** A valid reset token successfully set a new password (AC-6).

**Layout:** Centered auth card; success confirmation + primary CTA.

**Components:**

- Success panel (`role="status"`) with checkmark.
- Primary "Log in" / "შესვლა" → `/login`.

**Copy / Labels:**

- "Your password has been changed." / "თქვენი პაროლი შეიცვალა."
- CTA: "Log in" / "შესვლა".

**Empty / error states:**

- None — terminal success screen for the reset flow.

### Reset failed (expired/invalid)

**Entry point:** `/reset/:token` opened with an expired (>24h), already-used, or invalid token
(EDGE-2).

**Layout:** Centered auth card; explanatory alert + recovery action.

**Components:**

- Alert (`role="alert"`) explaining the link is no longer valid.
- Primary "Request a new link" / "ახალი ბმულის მოთხოვნა" → `/forgot`.

**Copy / Labels:**

- "This reset link has expired or has already been used." / "ეს ბმული ვადაგასულია ან უკვე
  გამოყენებულია."
- CTA: "Request a new link" / "ახალი ბმულის მოთხოვნა".

**Empty / error states:**

- `password_hash` is unchanged (EDGE-2). The only forward path is requesting a fresh link.

---

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

Part of **J1 — Mother onboarding** (the recurring "Log in" front door) and the re-entry path for all
later Mother-app journeys.

```
                         ┌──────────────┐
        (J1 verify-success CTA,         │  Login form  │  ◄── /login  (also /login?expired=1
         /signup link, guarded redirect)│   /login     │      from Session-expired, us_role_access_control)
                         └──────┬───────┘
                                │ submit
              ┌─────────────────┼───────────────────────────┬─────────────────────┐
       wrong creds        unverified              locked (≥5 fails OR             SUCCESS
       (AC-3)             (AC-2)                  correct pw in window, AC-4/EDGE-3) (AC-1)
              │                 │                           │                       │
       ┌──────▼──────┐   ┌──────▼───────────┐      ┌────────▼─────────┐    ┌────────▼────────┐
       │ Login error │   │ Verify-email-    │      │ Account-locked   │    │ Mother home     │
       │ notice      │   │ first notice     │      │ notice (~15 min) │    │ (/app, mother_id│
       │ (inline)    │   │ + Resend ────────┼──┐   │ submit disabled  │    │  principal)     │
       └──────┬──────┘   └──────────────────┘  │   └────────┬─────────┘    └─────────────────┘
              │ retry          │               │            │ "Forgot password?"
              └────────────────┘    /verify/resend          ▼
                                    (us_mother_signup)  ┌─────────────────────┐
                                                        │ Forgot-password     │ ◄── /forgot
                                                        │ request             │
                                                        └──────────┬──────────┘
                                                                   │ submit (ANY email)
                                                                   ▼
                                                        ┌─────────────────────┐
                                                        │ Reset-link-sent     │  (neutral, EDGE-1)
                                                        │ confirmation        │
                                                        └─────────────────────┘
                                                                   │  (email link)
                                                                   ▼
                                                        ┌─────────────────────┐  ◄── /reset/:token
                                                        │ Set-new-password    │
                                                        │ form                │
                                                        └─────┬──────────┬────┘
                                                  valid token │          │ expired/used/invalid
                                                   (AC-6)     │          │ (EDGE-2)
                                                       ┌──────▼─────┐ ┌──▼──────────────┐
                                                       │ Reset      │ │ Reset failed    │
                                                       │ success    │ │ (expired/invalid)│
                                                       │ → "Log in" │ │ → "Request new" │──┐
                                                       └─────┬──────┘ └─────────────────┘  │
                                                             └──► /login                    └─► /forgot
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **Bilingual:** Every label, helper, and error string ships in Georgian + English. The language
  toggle lives in the Public/Auth shell and persists; copy must not truncate or overflow when
  Georgian renders longer.
- **Keyboard nav:** Logical tab order (email → password → submit → secondary links). `Enter` in any
  field submits. Show/hide-password toggle is a real `<button>` reachable by keyboard with an
  `aria-pressed` state; the visibility change is announced.
- **Focus management:** On a server error, focus moves to the inline alert (`role="alert"`,
  `aria-live="assertive"`) so screen-reader users hear it immediately, then back to the first
  invalid/relevant field. On the Account-locked and Verify-first notices, focus lands on the alert.
- **Loading states:** Submit buttons show an in-button spinner and `aria-busy`, disable to prevent
  double-submit (relevant to EDGE-5 concurrent attempts — the UI shouldn't fire parallel requests,
  though atomicity is enforced server-side). Buttons re-enable on response.
- **Validation timing:** Inline field validation fires on blur and on submit, not on every keystroke,
  to avoid noisy screen-reader announcements.
- **WCAG AA:** All alerts meet 4.5:1 contrast and never rely on color alone (icon + text). Inputs
  have programmatic `<label>` association and `aria-describedby` for hints/errors. Touch targets ≥
  44×44px. The password show/hide control has a discernible accessible name in both languages.
- **Anti-enumeration in UI:** The Login error, Verify-first divergence, and Reset-link-sent copy are
  worded so timing/wording differences don't leak which emails exist (EDGE-1, AC-3) — the front end
  must not branch its messaging on "email not found".
- **No live lockout timer:** Account-locked copy says "about 15 minutes" rather than a ticking
  countdown, matching AC-4's auto-unlock semantics.

## Open Questions

- **Q-1 (carried from spec): Session issuance mechanism.** JWT vs server-side session + lifetime /
  refresh is a `/sdlc-tech` decision; UX assumes a successful login lands the mother on `/app` home
  and that "remember me" is **not** in v1 unless tech surfaces it.
- **Q-2 (carried from spec): Lockout scope (per-account vs per-account+IP).** No UX change either
  way; the Account-locked copy is identical. Confirm at Security.
- **Q-3 (carried from spec): Transactional email provider.** Reset-email rendering/deliverability
  depends on the provider chosen at `/sdlc-stack`; the in-app screens are provider-agnostic.
- **Q-4 (UX): "Remember me" / persistent session checkbox.** Not specified — should the Login form
  offer one? Defaulting to **no** until product confirms (ties to Q-1).
- **Q-5 (UX): Post-login destination on `?expired=1` redirect.** When login follows a
  session-expired bounce, should we return the mother to the originally-requested route or to
  `/app` home? Recommend returning to the original route; confirm with `us_role_access_control`.

## Decisions Log

- **Inline error/lock/verify notices, not separate routes.** The spec lists Login-error,
  Account-locked, and Verify-first as distinct "screens", but UX renders them as inline alerts on
  the Login form card rather than separate pages, so the mother can retry without navigation. They
  remain distinct, addressable states (announced to assistive tech) per the spec's intent.
- **Forgot-password always lands on the neutral confirmation.** Per EDGE-1, the Forgot-password
  request transitions to Reset-link-sent for *any* submitted email; the UI never shows a "no such
  account" message, removing the enumeration oracle at the UX layer.
- **Generic single login-error copy.** Per AC-3 / D-4, one "invalid email or password" message
  covers both wrong-email and wrong-password; UX does not distinguish them.
- **No live countdown on the lock notice.** AC-4 specifies auto-unlock after ~15 min; UX uses
  approximate copy to avoid implying second-precise behavior and to keep the screen state-driven, not
  timer-driven.
- **Reset success routes to Login (not auto-login).** AC-6 clears the lockout and lets the mother log
  in immediately; UX presents an explicit "Log in" CTA rather than silently authenticating, keeping
  the session-issuance path (Q-1) in one place.
- **Bilingual + WCAG AA treated as hard constraints**, applied to every string and control on this
  surface (per project Georgian+English / WCAG AA requirement).
