---
story_id: us_create_child_profile
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Create a child profile

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Bilingual: every label/copy string ships in Georgian (ka) + English (en). WCAG AA throughout. -->
<!-- SENSITIVE child health data (allergies, medical_notes, photo) — restricted display + redaction per §4 / §M+2. -->

## Screen Inventory

<!-- Expands the spec § Flat Screens. Cross-refs ux/app_map.md Screen Catalog (Mother app) + Route Map. -->

### Children list

**Entry point:** Mother app primary nav → "My Children" (`/app/children`). Also the post-create landing per AC-1 ("the new child appears in the mother's list").

**Layout:** Single-column list region under the area title; sticky primary action ("Add child") top-right on desktop, full-width bottom button on mobile. Each row = avatar (photo or initials placeholder) + name + age (derived from DOB).

**Components:**

- Page title "My Children" with child count.
- Child row: photo thumbnail (or neutral initials avatar when no `photo_url`), name, age. Row → Child profile view (`us_edit_child_profile`).
- Primary CTA button "Add child" → Add child form (`/app/children/new`).
- Empty state block (no children yet).

**Copy / Labels:**

- Title — ka: "ჩემი ბავშვები" / en: "My Children".
- Add CTA — ka: "ბავშვის დამატება" / en: "Add child".
- Empty state — ka: "ჯერ ბავშვი არ დაგიმატებიათ. დაამატეთ პროფილი, რომ ნანუნამ უსაფრთხოდ მიხედოს." / en: "You haven't added a child yet. Add a profile so a Nanuna can care for her safely."
- Row age — ka: "{n} წლის" / en: "{n} yrs".

**Empty / error states:**

- Empty list (AC-5 entry): friendly prompt + the "Add child" CTA repeated inline.
- List load failure: non-blocking retry banner ("Couldn't load your children — Retry"), CTA still reachable.
- Archived children are NOT shown here (governed by `us_edit_child_profile` AC-4) — out of scope for this story but noted so the list query is active-only.

---

### Add child form

**Entry point:** "Add child" CTA from Children list → `/app/children/new`.

**Layout:** Single-column form, two visually separated groups: (1) **Required** — name, date of birth; (2) **Optional care details** — allergies, medical notes, special needs, preferences, photo. The optional group carries a sensitivity banner. Sticky save/cancel footer.

**Components:**

- Text input "Child's name" (required).
- Date picker "Date of birth" (required; blocks future dates per AC-4 / EDGE-1; locale-aware date format ka/en).
- Sensitivity banner above the optional group (see copy).
- Textarea inputs: allergies, medical notes, special needs, preferences — each with a visible character counter approaching the length limit (EDGE-4; concrete limit = tech, Q-2).
- Photo upload control (sub-screen below; optional).
- Primary "Save" / secondary "Cancel" buttons. Save is enabled but submitting with invalid required fields surfaces inline errors (AC-4) — never silently.

**Copy / Labels:**

- Required group heading — ka: "სავალდებულო" / en: "Required".
- Name — ka: "ბავშვის სახელი" / en: "Child's name".
- DOB — ka: "დაბადების თარიღი" / en: "Date of birth".
- Optional group heading — ka: "დამატებითი ინფორმაცია (არასავალდებულო)" / en: "Care details (optional)".
- Sensitivity banner — ka: "ალერგია, სამედიცინო ჩანაწერები და ფოტო მგრძნობიარე ჯანმრთელობის მონაცემებია — ხილვადია მხოლოდ თქვენთვის და უფლებამოსილი პერსონალისთვის." / en: "Allergies, medical notes and the photo are sensitive health data — visible only to you and authorized staff."
- Allergies — ka: "ალერგიები" / en: "Allergies".
- Medical notes — ka: "სამედიცინო ჩანაწერები" / en: "Medical notes".
- Special needs — ka: "სპეციალური საჭიროებები" / en: "Special needs".
- Preferences — ka: "პრეფერენციები" / en: "Preferences".
- Save — ka: "შენახვა" / en: "Save". Cancel — ka: "გაუქმება" / en: "Cancel".

**Empty / error states:**

- Missing/blank name (AC-4) — inline under field: ka: "სახელი სავალდებულოა" / en: "Name is required".
- Missing/invalid/future DOB (AC-4, EDGE-1) — inline: ka: "მიუთითეთ მართებული დაბადების თარიღი (არა მომავალში)" / en: "Enter a valid date of birth (not in the future)".
- Over-limit free text (EDGE-4) — inline, rejected not truncated: ka: "ტექსტი ძალიან გრძელია" / en: "This text is too long".
- On any validation failure: no `CHILDREN` row created (AC-4); focus moves to the first offending field.

---

### Photo upload control

**Entry point:** In-form, inside the Add child form's optional group. Optional (AC-1: profile still created without it).

**Layout:** Compact picker: square preview tile + "Add photo" affordance; on mobile offers pick-from-library or capture. After pick, shows preview + "Remove" affordance.

**Components:**

- File picker / camera capture trigger.
- Preview thumbnail with remove control.
- Inline upload progress / non-blocking status text.

**Copy / Labels:**

- ka: "ფოტოს დამატება" / en: "Add photo".
- Remove — ka: "წაშლა" / en: "Remove".
- Hint — ka: "არასავალდებულო. ხილვადია მხოლოდ უფლებამოსილი პერსონალისთვის." / en: "Optional. Visible only to authorized staff."

**Empty / error states:**

- Upload fails / oversized / unsupported type (EDGE-3): non-blocking notice, rest of profile still saves (AC-1) — ka: "ფოტო ვერ შეინახა. პროფილი მაინც დაემატა — ფოტოს ხელახლა ცდა შეგიძლიათ." / en: "Photo wasn't saved. The profile was still added — you can retry the photo." Plus a "Retry" action.
- No photo chosen: neutral placeholder (initials avatar downstream).

---

### Create success / profile view

**Entry point:** After a successful save (AC-1) the mother lands on the saved child's profile view (`/app/children/:childId`) with a confirmation toast; the child also appears in Children list.

**Layout:** Read view of the saved child — header (photo/avatar + name + age), then a **sensitive section** for allergies/medical notes/special needs (visually flagged as restricted), then non-sensitive preferences. Entry point to edit/archive (owned by `us_edit_child_profile`).

**Components:**

- Confirmation toast on arrival.
- Child header (photo/avatar, name, age).
- Sensitive-data section with a restricted-display marker (lock/eye icon + label) — values shown to the owning mother (she is authorized), but the section is labelled as sensitive so the redaction/restriction model is visible and consistent with what staff/Nanuna views suppress.
- "Edit" / "Archive" actions (behavior in `us_edit_child_profile`).

**Copy / Labels:**

- Toast — ka: "ბავშვი დაემატა" / en: "Child added".
- Sensitive section label — ka: "მგრძნობიარე ჯანმრთელობის მონაცემები" / en: "Sensitive health data".
- Restriction note — ka: "ხილვადია მხოლოდ თქვენთვის და უფლებამოსილი პერსონალისთვის." / en: "Visible only to you and authorized staff."

**Empty / error states:**

- Optional fields left empty (AC-1): show "Not provided" placeholders rather than blank gaps — ka: "არ არის მითითებული" / en: "Not provided".
- Photo absent: initials avatar.

---

### Validation error state

**Entry point:** Triggered inline on the Add child form when required fields are missing/invalid (AC-4). Not a separate route — an in-form state of the Add child form.

**Layout:** Errors render inline beneath each offending field; an optional summary region at the top of the form lists all errors and links to each field (helps screen-reader + keyboard users).

**Components:**

- Per-field inline error text (associated to the input via `aria-describedby`).
- Error summary list at top (links jump focus to fields).
- `aria-invalid` set on offending inputs.

**Copy / Labels:**

- Summary heading — ka: "გთხოვთ, შეასწოროთ ქვემოთ მითითებული ველები" / en: "Please fix the fields below".
- (Field-level messages reused from Add child form above.)

**Empty / error states:**

- This screen IS the error state; on correction, errors clear field-by-field as the user fixes them.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map Journey J1 (Mother onboarding). -->

```
[J1 · Mother onboarding — child-profile leg]

Children list (/app/children)
  │  (empty? show prompt + CTA — AC-5)
  └─ tap "Add child"
        ▼
Add child form (/app/children/new)
  │  name + DOB required; optional sensitive care details (banner)
  │
  ├─ optional: Photo upload control ──fails/oversized──▶ non-blocking "photo not saved" (EDGE-3)
  │                                                         │ (profile still proceeds)
  │                                                         ▼
  └─ tap "Save"
        │
        ├─ INVALID (missing name / future DOB / over-limit) ──▶ Validation error state (AC-4, EDGE-1, EDGE-4)
        │        (no CHILDREN row written) ──── fix ──▶ back to Add child form
        │
        └─ VALID ──▶ CHILDREN row created (mother_id from session — AC-1/AC-3)
                     audit child.created, sensitive fields redacted (AC-1/AC-2, EDGE-5)
                        ▼
                  Create success / profile view (/app/children/:childId)
                     toast "Child added"; new child shows in Children list
                        │
                        └─▶ (Edit / Archive → us_edit_child_profile)

Repeat add → another independent CHILDREN row, same mother_id (AC-5)
```

## Interaction Details

<!-- WCAG AA, keyboard, loading. -->

- **Keyboard navigation:** logical tab order Name → DOB → (sensitivity banner is informational, not a tab stop) → Allergies → Medical notes → Special needs → Preferences → Photo → Save → Cancel. The error-summary links are keyboard-focusable and move focus to the target field on activation.
- **WCAG AA:** all form inputs have visible, programmatically-associated `<label>`s; errors linked via `aria-describedby` and `aria-invalid`; the sensitivity banner uses text + icon (not colour alone) to convey restriction; contrast ≥ 4.5:1 for text and ≥ 3:1 for the restricted-section marker; date picker operable by keyboard with a typed fallback.
- **Redaction in the UI:** the owning mother sees her own child's sensitive values (she is authorized), but the section is explicitly labelled "Sensitive health data / restricted" so the model is consistent with staff and Nanuna views that suppress or restrict it. Nothing sensitive is ever echoed into toasts, page titles, or URLs.
- **Loading states:** Save shows an inline spinner + disabled button while writing (prevents double-submit / duplicate child); photo upload shows independent progress without blocking the rest of the form (EDGE-3); list load shows skeleton rows.
- **Bilingual:** labels/copy resolve from the active locale (ka/en); date and age formatting are locale-aware; layout tolerates Georgian's longer strings without truncation.
- **Announcements:** on successful save the toast text is announced via an `aria-live="polite"` region; validation errors are announced via the summary region on submit.

## Open Questions

- **Q-1 (carried from spec):** Photo storage + retention — object storage vs DB blob, and the §M+2 retention period are tech/stack decisions (§M+4 / §Constraints).
- **Q-2 (carried from spec):** Plausibility bounds for DOB and length limits for the free-text fields are deferred to tech — the UI shows a character counter but the limit value is TBD.
- **UX-Q1:** Should the post-create landing be the profile view (assumed here, matches AC-1 "appears in the list") or return to the list with the new row highlighted? Defaulted to profile view; confirm with product.

## Decisions Log

- **Reused app_map screens, no new ones.** All five spec flat screens map 1:1 to existing Mother-app Screen Catalog entries (Children list, Add child form, Child photo upload, Child profile view, Validation error state) and the `/app/children/*` routes. No additions to app_map needed.
- **Sensitivity is shown to the owner but always labelled restricted.** Chosen so the redaction/restricted-display model (§4 / §M+2) is visible and consistent across mother / staff / Nanuna views; rejected silently showing sensitive values unmarked, which would hide the restriction model from the user.
- **Photo failure is non-blocking by design (EDGE-3).** The save flow proceeds without the photo and surfaces a retry, matching AC-1's "photo is optional".
- **Validation is inline + summarized.** Chosen the dual inline-error + top-summary pattern for AC-4 to satisfy WCAG AA error identification and keyboard/screen-reader navigation; rejected a single top-only banner (poor field association) and a single inline-only model (hard to discover all errors).
