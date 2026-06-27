---
story_id: us_staff_accounts
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Staff account provisioning

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->

This story owns the admin-only **Staff** section of the Reception / Admin console
(`/console/staff`, guard `role:admin`) plus one Public/Auth shell screen for the invitee
(`/staff/accept/:token`). It is the whole of **J7 — Staff provisioning (admin)**: Staff list →
Create-staff (email + role) → Invite-sent → *invite email* → Set-password (invitee); plus role
change. Account minting is restricted to the elevated admin (D-1); every create / role-change is a
permission event audited with before/after (D-3). The Forbidden notice that guards non-admins is
**owned by `us_role_access_control`** — this story only references it. All screens render Georgian +
English at WCAG AA.

## Screen Inventory

<!-- Expand each screen listed in spec.md § Flat Screens. Add any additional screens discovered during UX planning. -->

### Staff list (admin)

**Entry point:** Route `/console/staff` — admin-only nav item under the console's "Staff" section
(visible only to the elevated admin; ordinary `reception_admin` / `nanuna` never see the nav entry,
and a direct hit is bounced to Forbidden by `us_role_access_control`).

**Layout:** Console content area — page header with "Add staff" primary action, then a table/list of
staff rows. Console left-nav persists.

**Components:**

- Page header: title + primary "Add staff" button → Create-staff form.
- Staff table: columns Name/Email, Role (badge: `reception_admin` / `nanuna` / admin-elevated),
  Status (Active / Invite pending — invite sent but password not yet set, AC-2/EDGE-3), Actions.
- Per-row "Change role" control → opens Role-change control.
- Per-row "Resend invite" for rows still in "Invite pending" (EDGE-3 re-issue).
- Role badge rendering must distinguish the elevated **admin** from an ordinary `reception_admin`
  (ties to Q-3 — flag vs distinct role; UI shows an "Admin" marker regardless of the underlying model).

**Copy / Labels:**

- Title: "Staff" / "თანამშრომლები".
- Primary: "Add staff" / "თანამშრომლის დამატება".
- Status: "Active" / "აქტიური", "Invite pending" / "მოწვევა მიმდინარეობს".
- Role: "Reception" / "მიმღები", "Caregiver (Nanuna)" / "ნანუნა (აღმზრდელი)", "Admin" / "ადმინი".

**Empty / error states:**

- Empty: no staff yet → "No staff accounts yet. Add your first." / "თანამშრომლები ჯერ არ არის."
  with the "Add staff" CTA highlighted.
- A non-admin who somehow reaches this route is shown the **Forbidden / not-authorized notice**
  (`us_role_access_control`, AC-3) — never a partial list.

### Create-staff form

**Entry point:** "Add staff" from the Staff list → route `/console/staff/new` (guard `role:admin`).

**Layout:** Console content area or modal over the Staff list — email field + role selector + create action.

**Components:**

- Email field (`type=email`, trimmed + lowercased; case-insensitive uniqueness per EDGE-1).
- Role selector — **only** `reception_admin` and `nanuna` are offered (radio or select). `mother`
  and any other value are not selectable (EDGE-2 enforced at the UI as well as server-side).
- Primary "Create & send invite" button (loading state) — makes clear no password is typed here (D-2).
- "Cancel" → back to Staff list.

**Copy / Labels:**

- Title: "Add a staff member" / "თანამშრომლის დამატება".
- Email: "Email" / "ელფოსტა".
- Role: "Role" / "როლი" with options "Reception" / "მიმღები" and "Caregiver (Nanuna)" /
  "ნანუნა (აღმზრდელი)".
- Primary: "Create & send invite" / "შექმნა და მოწვევის გაგზავნა".
- Helper: "They'll set their own password from the invite email." / "ისინი თავად დააყენებენ
  პაროლს მოწვევის ბმულიდან." (D-2 — admin never sets the password).

**Empty / error states:**

- Empty/malformed email or no role → inline validation; submit blocked.
- Email already in `USERS` (mother or staff, EDGE-1) → inline error "This email is already in use."
  / "ეს ელფოსტა უკვე გამოყენებულია."; no row created.
- Invalid role selection (EDGE-2) is unreachable via the UI control; if forced, server rejects and a
  generic error is shown.
- On success → Invite-sent confirmation.

### Role-change control

**Entry point:** "Change role" on a Staff list row (AC-4). Inline editor or small modal anchored to
the row.

**Layout:** Compact control showing current role, target-role selector, confirm/cancel.

**Components:**

- Current role (read) + target role selector (`reception_admin` ↔ `nanuna`).
- Confirm "Save role change" (loading state) + Cancel.
- Before/after summary line so the admin sees exactly what will change (mirrors the audited
  before/after, D-3): "Reception → Caregiver (Nanuna)".
- Last-admin guard messaging surface (EDGE-4 / Q-2): if the change would remove the final admin's
  elevation, the confirm is blocked with an explanatory message.

**Copy / Labels:**

- Title: "Change role" / "როლის შეცვლა".
- "Change from {old} to {new}?" / "შეცვლა {old}-დან {new}-ზე?".
- Primary: "Save role change" / "ცვლილების შენახვა".
- Last-admin block (EDGE-4): "You can't remove the last admin." / "ბოლო ადმინის წაშლა შეუძლებელია."

**Empty / error states:**

- No-op (target == current) → confirm disabled.
- Last-admin violation (EDGE-4) → blocked with the message above (exact rule per Q-2).
- A non-admin attempting a role change is refused (AC-3 → Forbidden, `us_role_access_control`).
- Mid-session role change of the *acting* admin's own role takes effect on subsequent decisions
  (`us_role_access_control` EDGE-5) — UI may need to re-evaluate nav visibility after a self-change.

### Invite-sent confirmation

**Entry point:** After a successful Create-staff (AC-1) — the set-password invite was emailed.

**Layout:** Confirmation panel (modal or inline banner) over/above the Staff list, which now shows
the new row as "Invite pending".

**Components:**

- Confirmation message (`role="status"`) naming the email the invite went to.
- "Done" → returns to Staff list; the new row is visible with "Invite pending" + "Resend invite".

**Copy / Labels:**

- "Invite sent to {email}." / "მოწვევა გაიგზავნა {email}-ზე."
- Helper: "They'll appear as active once they set their password." / "ისინი გააქტიურდებიან პაროლის
  დაყენების შემდეგ."

**Empty / error states:**

- If the invite email fails to enqueue, surface a non-blocking warning with "Resend invite"; the
  `USERS` row still exists (creation and email are distinct, AC-1/AC-2).

### Set-password (invitee)

**Entry point:** Route `/staff/accept/:token` — opened by the staff member from the invite email
(AC-2). This is a **Public/Auth shell** screen (no login required; the token is the credential).

**Layout:** Centered auth card, same shell as the mother reset screens for consistency.

**Components:**

- New-password field (`type=password`, autocomplete `new-password`, show/hide toggle).
- Confirm-password field with inline match check.
- Min-8-character hint (per `us_mother_signup` D-4).
- Primary "Set password & continue" (loading state) → on success, account becomes usable; route to
  `/login` (login itself is owned by `us_mother_login`).

**Copy / Labels:**

- Title: "Set your password" / "დააყენეთ პაროლი".
- Subtitle: "Welcome to Nanuna. Choose a password to finish setting up your account." / "მოგესალმებით
  Nanuna-ში. აირჩიეთ პაროლი ანგარიშის დასასრულებლად."
- Fields: "Password" / "პაროლი", "Confirm password" / "გაიმეორეთ პაროლი".
- Hint: "At least 8 characters." / "მინიმუმ 8 სიმბოლო."
- Primary: "Set password & continue" / "პაროლის დაყენება და გაგრძელება".

**Empty / error states:**

- Too short / mismatch → inline validation, submit blocked.
- Token expired or already used (EDGE-3) → "Invite expired" screen state: "This invite has expired or
  was already used. Ask an admin to re-send it." / "ეს მოწვევა ვადაგასულია ან უკვე გამოყენებულია.
  სთხოვეთ ადმინს ხელახლა გაგზავნა." The account stays unusable until a valid invite is completed.

### Forbidden / not-authorized notice (referenced — owned by us_role_access_control)

**Entry point:** A non-admin (`reception_admin`, `nanuna`, or `mother`) attempts any staff-management
action or route (AC-3). This story does **not** define the screen — it is the cross-cutting
Forbidden screen from `us_role_access_control`; listed here only to map the AC-3 surface.

**Layout / Components / Copy:** See `us_role_access_control` ux.md (Forbidden / not-authorized
notice). The denied attempt is also audited (AC-3 / AC-6).

---

## Flow Diagram

<!-- ASCII or Mermaid diagram showing screen-to-screen transitions for the happy path and key error branches. -->

This is **J7 — Staff provisioning (admin)** end to end, plus the role-change branch.

```
  (admin nav, role:admin)
        │
        ▼
 ┌───────────────┐   "Change role"   ┌─────────────────────┐
 │ Staff list    │──────────────────►│ Role-change control │ (AC-4)
 │ /console/staff│                   │  before → after     │
 │ (admin only)  │◄────save / cancel─┤  last-admin guard ──┼─► blocked (EDGE-4)
 └──────┬────────┘                   └─────────────────────┘
        │ "Add staff"
        ▼
 ┌──────────────────────┐
 │ Create-staff form    │  /console/staff/new
 │  email + role         │
 │  ∈ {reception, nanuna}│
 └──────┬───────────────┘
        │ submit
   ┌────┼───────────────────────┐
 email exists (EDGE-1)     invalid role (EDGE-2)          SUCCESS (AC-1)
   │ inline error            │ blocked at control            │
   └────┬───────────────────┘                               ▼
        │ retry                                   ┌─────────────────────┐
        └────────────────────────────────────────┤ Invite-sent          │
                                                  │ confirmation         │
                                                  │ (row = Invite pending)│
                                                  └──────────┬───────────┘
                                                             │  invite email
                                                             ▼
                                                  ┌─────────────────────┐  /staff/accept/:token
                                                  │ Set-password         │  (Public/Auth shell)
                                                  │ (invitee)            │
                                                  └─────┬──────────┬─────┘
                                          valid token   │          │ expired/used (EDGE-3)
                                            (AC-2)       │          ▼
                                                         │   ┌─────────────────┐
                                                         ▼   │ Invite expired  │──► admin re-sends
                                                  ┌──────────┐│ (ask admin)     │   ("Resend invite"
                                                  │ → /login ││└─────────────────┘    on Staff list)
                                                  │ account  │
                                                  │ usable   │
                                                  └──────────┘

  Non-admin attempts any of the above (AC-3) ──► Forbidden / not-authorized
                                                  (owned by us_role_access_control) + audit
```

## Interaction Details

<!-- Micro-interactions, animation constraints, keyboard/accessibility notes. -->

- **Bilingual:** Every label, role name, status, and error renders in Georgian + English; role names
  must stay unambiguous in both ("Caregiver (Nanuna)" keeps the role term recognizable).
- **Role visibility is least-privilege at the UI too:** the "Staff" nav entry and all staff routes
  are hidden from non-admins; the server still enforces (AC-3) — the hidden nav is defense-in-depth,
  not the gate.
- **Keyboard nav:** Table rows expose their "Change role" / "Resend invite" actions as real buttons
  in tab order. The Create-staff and Set-password forms submit on `Enter`; the role selector is
  operable with arrow keys (radio group) or as a labeled `<select>`.
- **Loading states:** "Create & send invite", "Save role change", and "Set password" buttons show an
  in-button spinner + `aria-busy` and disable to prevent double-submit (a doubled create would hit
  the EDGE-1 uniqueness error anyway, but the UI should not fire it twice).
- **Focus management:** On the inline EDGE-1 "email already in use" error, focus returns to the email
  field with the error announced (`role="alert"`). On the Invite-sent confirmation, focus moves to the
  confirmation (`role="status"`). On the Set-password expired state, focus moves to the explanatory
  alert.
- **Before/after clarity for audited changes:** the Role-change control explicitly shows
  "{old} → {new}" so the admin's mental model matches the audited before/after record (D-3).
- **Destructive-ish confirmation for role change:** changing a role (especially toward removing
  admin) requires an explicit confirm step; the last-admin case is hard-blocked (EDGE-4).
- **WCAG AA:** ≥4.5:1 contrast; status communicated by badge text + shape, not color alone; inputs
  have associated labels and `aria-describedby` hints; touch targets ≥44×44px; show/hide-password
  control has a discernible name in both languages.

## Open Questions

- **Q-1 (carried from spec): Staff deactivation / offboarding.** Not in this story — there is no
  "disable / remove staff" UI here. When that lands, the Staff list will need a Status =
  "Deactivated" and an action; flagged for a follow-up story.
- **Q-2 (carried from spec): Last-admin protection rule (EDGE-4).** The Role-change control reserves
  a hard-block state, but the exact rule (and whether self-demotion is blocked vs requires a second
  admin) is unconfirmed — needs product / Security.
- **Q-3 (carried from spec): Admin elevation modeling (flag vs distinct role).** Affects how the
  Staff list renders the "Admin" badge and whether the role selector should ever offer "admin".
  Currently the UI shows an Admin marker but the Create/Change controls only offer
  `reception_admin` / `nanuna`; revisit at `/sdlc-tech` (ties to `us_role_access_control` Q-2).
- **Q-4 (UX): Invite-pending lifetime surfaced to the admin.** Should the Staff list show how long
  until an outstanding invite expires (EDGE-3, 24h-style TTL)? Recommend a relative "expires in …"
  hint on pending rows; confirm copy + TTL with tech.
- **Q-5 (UX): Create-staff as modal vs full route.** Route Map lists `/console/staff/new`; UX leans
  toward a route for deep-linkability but a modal would keep the admin in list context. Confirm with
  the console's overall modal/route convention.

## Decisions Log

- **Forbidden screen referenced, not redefined.** AC-3's "Forbidden / not-authorized notice" is the
  cross-cutting screen owned by `us_role_access_control`; this ux.md maps the AC-3 surface to it
  rather than specifying a second Forbidden screen, keeping a single canonical authz-denial screen.
- **Role selector offers only operator roles.** Per EDGE-2 / §3, the Create-staff and Role-change
  controls expose only `reception_admin` and `nanuna`; `mother` is never selectable at the UI, with
  server-side rejection as backstop.
- **Admin never types the staff password.** Per D-2, Create-staff ends at "send invite"; the password
  is set only on the invitee Set-password screen. The Create form copy states this explicitly so the
  admin doesn't expect a password field.
- **Invite-pending is a first-class list status.** Because account creation and password-set are
  distinct (AC-1 vs AC-2) and invites can expire (EDGE-3), the Staff list shows "Invite pending" +
  "Resend invite" rather than treating a created account as immediately usable.
- **Role-change shows audited before/after in the UI.** D-3 audits before/after role; the control
  mirrors that with a "{old} → {new}" summary so the operator sees exactly what is recorded.
- **Set-password (invitee) reuses the Public/Auth shell.** For visual + accessibility consistency it
  shares the shell/layout with the mother reset screens (`us_mother_login`), differing only in copy.
- **Bilingual + WCAG AA treated as hard constraints** across every screen in this section.
