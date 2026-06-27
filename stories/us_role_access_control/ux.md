---
story_id: us_role_access_control
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Role-based access control

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

This is the **authz spine** (§3) — a cross-cutting enforcement story, not a feature area. It adds
almost no net-new navigable UI; its surface is the **authorization layer applied to every other
story's screens**. Concretely, it owns exactly two cross-cutting screens from the app_map's
**Cross-cutting** catalog — **Forbidden / not-authorized** (`/403`) and **Session-expired /
re-login** (`/login?expired=1`) — plus the *enforcement behavior* that every area (Mother app,
Reception/Admin console, Nanuna app) renders when a request fails a role or tenant-scope check. It
is the screen other stories reference (e.g. `us_staff_accounts` AC-3) rather than redefine. The two
screens render Georgian + English at WCAG AA.

Per the task scope, this ux.md is deliberately focused on those **two screens + the enforcement
behavior**; it does not re-spec any feature screen — it describes how every feature screen behaves
when authz denies access.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### Forbidden / not-authorized notice

**Entry point:** Route `/403`. Reached whenever an authenticated request fails a **role** or
**tenant-scope** check (AC-6) — e.g. a mother requesting another `mother_id`'s resource (AC-1 /
EDGE-1 IDOR), a `nanuna` requesting an unassigned or released child (AC-2 / EDGE-3), a
`reception_admin` reaching out-of-duty data or staff management (AC-3 / EDGE-2), or any non-admin
hitting `/console/staff` (`us_staff_accounts` AC-3). The actor **is** authenticated — they simply
lack rights for *this* resource — so this is distinct from Session-expired.

**Layout:** Full-page centered notice inside whatever shell the user is already in (Mother `/app`,
console `/console`, or caregiver `/caregiver`), preserving that area's nav so the user can navigate
to something they *are* allowed to see. Not a modal — a stable, addressable page (`/403`).

**Components:**

- Status illustration/icon (informational, not alarming — this is an access boundary, not an error).
- Headline + short explanation that the user doesn't have access to *this* item (never revealing
  whether the item exists — IDOR responses are "not found / forbidden" indistinguishably, EDGE-1).
- Primary CTA back to the user's own home for their role: Mother → `/app`, reception/admin →
  `/console/today`, nanuna → `/caregiver`.
- Secondary "Go back" (browser-history) link.
- No detail about the protected resource, its owner, or its id (no leakage, AC-1/EDGE-1).

**Copy / Labels:**

- Title: "You don't have access to this" / "თქვენ არ გაქვთ წვდომა ამ გვერდზე".
- Body: "This page or item isn't available to your account." / "ეს გვერდი ან ჩანაწერი თქვენი
  ანგარიშისთვის ხელმისაწვდომი არ არის." (deliberately neutral — does not confirm the resource exists).
- Primary: "Back to home" / "მთავარ გვერდზე".

**Empty / error states:**

- This screen **is** the terminal denial state. It must look identical whether the resource doesn't
  exist or exists-but-forbidden (EDGE-1 anti-enumeration / anti-IDOR). It never renders any fragment
  of the protected data. The denial is audited server-side (AC-6) — no UI affordance exposes that.

### Session-expired / re-login prompt

**Entry point:** Route surface `/login?expired=1`. Reached when a request is **unauthenticated** or
the session is **expired/invalid** (EDGE-4) — the check runs *before* any role/tenant evaluation, so
the user is treated as a stranger and never gets a permissive default. Also the landing for a stale
role/session after a mid-session role change forces re-auth, if tech chooses that path (EDGE-5,
Q-1).

**Layout:** The **Login form** (owned by `us_mother_login`) rendered with an "expired" banner above
it. Reusing `/login` keeps a single login surface; the `?expired=1` param drives the banner and the
return-to-original-route behavior.

**Components:**

- Inline banner (`role="status"`) above the Login form explaining the session ended.
- The standard Login form (email/password/submit) from `us_mother_login` — this story does **not**
  re-implement login, it only adds the expired affordance.
- A preserved return destination so that, after re-login, the user is sent back to the route they
  were on when the session lapsed (subject to a fresh authz check — re-login does not bypass AC-1..6).

**Copy / Labels:**

- Banner: "Your session has expired. Please log in again." / "თქვენი სესია ამოიწურა. გთხოვთ,
  ხელახლა შეხვიდეთ."
- (Form labels/CTAs come from `us_mother_login`.)

**Empty / error states:**

- If a deep link to a guarded route is hit with no session at all, the same screen appears (no
  distinction between "never logged in" and "expired", to avoid leaking session state). After
  successful re-login, authz still applies — if the original route is now forbidden (e.g. role
  changed, EDGE-5), the user is routed to Forbidden, not silently shown stale content.

### Enforcement behavior (cross-cutting — applied to every other story's screens)

**Not a navigable screen** — this is the contract every feature screen obeys. Captured here because
it is this story's real "UI" surface:

- **Nav/affordance gating (defense-in-depth):** UI hides actions/nav a role can't use (e.g. the
  admin-only "Staff" nav, `us_staff_accounts`; reception-only console nav; nanuna sees only assigned
  children). Hiding is *not* the gate — the server enforces; hidden affordances just avoid dead-ends.
- **Denied data fetch → Forbidden, not a broken screen:** when a screen's read is refused (403/404
  from the API per AC-6/EDGE-1), the screen routes to `/403` rather than rendering an empty or
  half-populated view. It never displays another tenant's data, even momentarily.
- **Unauthenticated/expired fetch → Session-expired:** any 401 (EDGE-4) from any screen redirects to
  `/login?expired=1`, preserving the attempted route for post-login return.
- **Stale-assignment behavior (EDGE-3):** a nanuna's link to a child that has been released stops
  resolving — opening it lands on Forbidden, not a cached care card.
- **Mid-session role change (EDGE-5):** after a role change, subsequent authorization decisions use
  the new role; the UI re-evaluates nav visibility on the next navigation/refresh (exact
  re-evaluation timing is Q-1, coupled to the session mechanism).
- **Tenant scope is invisible to the user but absolute:** the UI never sends a chooseable
  `mother_id`; scope is always session-derived (AC-5 / D-1). There is no "view as another mother"
  affordance anywhere.

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

Cross-cutting: this overlays **every** journey (J1–J8). The "happy path" of authz is invisible — the
user simply sees the screen they're entitled to. The branches below are what this story renders.

```
        Any authenticated request on any screen (J1–J8)
                          │
                          ▼
                 ┌──────────────────┐
                 │ Authz check       │  (role + tenant scope, AC-1..AC-5;
                 │ (server-enforced) │   tenant = session-derived mother_id, D-1)
                 └───────┬───────────┘
        ┌────────────────┼───────────────────────────────┐
   AUTHORIZED       ROLE / TENANT FAIL              NO / EXPIRED SESSION
   (invisible)      (AC-1/2/3, EDGE-1/2/3)          (EDGE-4)
        │                │                                │
        ▼                ▼                                ▼
  ┌───────────┐  ┌──────────────────────┐      ┌──────────────────────────┐
  │ Requested │  │ Forbidden /          │      │ Session-expired / re-login│  /login?expired=1
  │ screen    │  │ not-authorized  /403 │      │ (Login form + banner)     │
  │ renders   │  │ (no data leaked,     │      └───────────┬──────────────┘
  └───────────┘  │  audited AC-6)       │                  │ re-login (us_mother_login)
                 └──────────┬───────────┘                  ▼
                            │ "Back to home"      ┌──────────────────────┐
                            ▼                     │ re-run authz on the   │
                   role home (/app,               │ original route        │
                   /console/today, /caregiver)    └─────┬──────────┬──────┘
                                                  authorized      now forbidden
                                                  (EDGE-5: role   (EDGE-5)
                                                   unchanged)        │
                                                       ▼             ▼
                                                  original screen   Forbidden /403

  Audit trail: every denial (Forbidden + refused requests) is written as an AUDIT_LOG
  permission/security event (AC-6) — no UI surface exposes it.
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **Bilingual:** Both cross-cutting screens render Georgian + English; copy stays neutral (no
  resource names, ids, or owner hints) in either language.
- **Anti-enumeration / anti-IDOR in the UI:** Forbidden copy is identical for "doesn't exist" and
  "exists but forbidden" (EDGE-1). The front end must not branch messaging or timing on which case it
  is, and must never paint protected data before the authz result is known (no optimistic render of
  tenant data).
- **No permissive default in the client:** while the authz/session check is pending, screens show a
  neutral loading state, never a default-populated or last-cached tenant view (EDGE-4 — never default
  to a permissive scope).
- **Keyboard nav & focus:** On routing to Forbidden, focus moves to the page heading (`role="heading"`,
  `tabindex="-1"`) and the notice is announced (`aria-live`). The "Back to home" CTA is a real link in
  tab order. On Session-expired, focus moves to the banner then to the email field of the reused
  Login form.
- **Screen-reader semantics:** Forbidden uses `role="region"` with an accessible name; the headline is
  a real heading. Session-expired banner is `role="status"` (not assertive — it's informational, the
  user will act via the form).
- **Loading states:** Authz-gated screens display skeletons/spinners with `aria-busy` until the
  authorized data arrives; on denial they transition cleanly to `/403` (no flash of content).
- **WCAG AA:** ≥4.5:1 contrast on both screens; meaning never by color alone (icon + text); touch
  targets ≥44×44px; the reused Login form's accessibility is inherited from `us_mother_login`.
- **Return-to-route after re-login:** preserved destination is sanitized; after re-login authz
  re-runs, so a once-allowed route that is now forbidden (EDGE-5) deterministically lands on Forbidden
  rather than stale content.

## Open Questions

- **Q-1 (carried from spec): Authorization mechanism & session coupling.** Whether enforcement is
  middleware / Postgres RLS / policy layer, and how mid-session role changes (EDGE-5) re-evaluate, is
  a `/sdlc-tech` decision coupled to `us_mother_login` Q-1. UX impact: whether a role change forces an
  immediate re-login (routing through Session-expired) or silently re-evaluates on next navigation.
- **Q-2 (carried from spec): Admin elevation modeling (flag vs distinct role).** Affects which nav
  affordances are gated for the elevated admin vs ordinary `reception_admin`; resolve with
  `us_staff_accounts` Q-3 at `/sdlc-tech`. No change to the two screens themselves.
- **Q-3 (carried from spec): Audit volume for denied attempts (AC-6).** Whether every denial or only
  suspicious patterns are audited is a Security-stage call. No UI surface either way (denials are not
  shown to the user), but it shapes whether the Forbidden screen should ever offer a "report a
  problem" path (currently: no).
- **Q-4 (UX): Distinct `/403` page vs in-shell inline state.** Recommend the addressable `/403` route
  (per Route Map) so denials are linkable/testable, rendered within the current area's shell. Confirm
  no feature screen needs an *inline* forbidden partial instead of a full route.
- **Q-5 (UX): Post-re-login destination policy.** Confirm the return-to-original-route behavior
  (vs always landing on role home) with `us_mother_login` Q-5 — they must agree on the
  `?expired=1` contract.

## Decisions Log

- **Scope limited to two screens + enforcement behavior.** Per the cross-cutting nature of this story
  (spec: "adds almost no net-new mother-facing UI"), this ux.md specifies only Forbidden and
  Session-expired and the behavior every other screen obeys — it does not re-spec feature screens.
- **Forbidden and Session-expired are deliberately separate.** Authenticated-but-unauthorized (AC-6,
  `/403`) is distinct from unauthenticated/expired (EDGE-4, `/login?expired=1`): different cause,
  different recovery (navigate elsewhere vs log in again). Conflating them would either over-prompt
  for login or hide that a session lapsed.
- **Single canonical denial/expiry screens, referenced by other stories.** `us_staff_accounts` (and
  any future story) points at *these* screens rather than defining their own, keeping authz feedback
  consistent app-wide.
- **Session-expired reuses the `us_mother_login` Login form.** Rather than a second login surface, the
  expired state adds a banner + `?expired=1` to `/login`, keeping one login implementation and one
  set of accessibility guarantees.
- **No data ever rendered before authz resolves; identical Forbidden for missing vs forbidden.**
  Encodes the IDOR/anti-enumeration discipline (D-1, EDGE-1) at the UX layer: neutral copy, no
  optimistic tenant render, no client-chooseable `mother_id`.
- **Hidden affordances are defense-in-depth, not the gate.** UI hides actions a role can't use, but
  every screen still routes to Forbidden on a server denial — the client never assumes its hiding is
  authoritative.
- **Bilingual + WCAG AA treated as hard constraints** on both cross-cutting screens.
