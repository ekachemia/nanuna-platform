---
story_id: us_edit_child_profile
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Edit or archive a child profile

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Bilingual: every label/copy string ships in Georgian (ka) + English (en). WCAG AA throughout. -->
<!-- SENSITIVE child health data (allergies, medical_notes, photo) — restricted display + redaction per §4 / §M+2. Edits are audited with before/after; sensitive values redacted in the trail. -->

## Screen Inventory

<!-- Expands the spec § Flat Screens. Cross-refs ux/app_map.md Screen Catalog (Mother app) + Route Map. -->

### Child profile view

**Entry point:** Children list row (`us_create_child_profile`) → `/app/children/:childId`. The read view and the entry point to Edit and Archive.

**Layout:** Read view — header (photo/avatar + name + age), a flagged **sensitive section** (allergies / medical notes / special needs), then non-sensitive preferences. Action bar with "Edit" and "Archive". If the child is archived, an archived-state indicator replaces the actions (see Archived state indicator).

**Components:**

- Child header (photo/avatar, name, age).
- Sensitive-data section with a restricted-display marker (lock/eye icon + label); values shown to the owning mother (authorized), section labelled restricted.
- Non-sensitive preferences block.
- "Edit" → Edit child form; "Archive" → Archive confirmation.

**Copy / Labels:**

- Edit — ka: "რედაქტირება" / en: "Edit". Archive — ka: "დაარქივება" / en: "Archive".
- Sensitive section label — ka: "მგრძნობიარე ჯანმრთელობის მონაცემები" / en: "Sensitive health data".
- Restriction note — ka: "ხილვადია მხოლოდ თქვენთვის და უფლებამოსილი პერსონალისთვის." / en: "Visible only to you and authorized staff."

**Empty / error states:**

- Unprovided optional fields: "Not provided" placeholder — ka: "არ არის მითითებული" / en: "Not provided".
- Attempt to open a child not owned by the mother (EDGE-1): the route resolves to Forbidden / not-authorized (app_map cross-cutting `/403`); nothing about the other child is revealed.
- Load failure: retry banner.

---

### Edit child form

**Entry point:** "Edit" from Child profile view → `/app/children/:childId/edit`. Same fields as create, pre-filled (AC-1).

**Layout:** Identical structure to the Add child form (required group: name, DOB; optional sensitive care group with sensitivity banner; photo control; sticky save/cancel) — but pre-populated with current values.

**Components:**

- Pre-filled name (required), DOB (required), allergies, medical notes, special needs, preferences, photo (with current photo preview + replace/remove).
- Sensitivity banner above the optional group.
- Character counters on free-text fields (EDGE-4; limit = tech).
- "Save changes" / "Cancel".

**Copy / Labels:**

- Save — ka: "ცვლილებების შენახვა" / en: "Save changes". Cancel — ka: "გაუქმება" / en: "Cancel".
- Sensitivity banner — ka: "ალერგია, სამედიცინო ჩანაწერები და ფოტო მგრძნობიარე ჯანმრთელობის მონაცემებია — ხილვადია მხოლოდ თქვენთვის და უფლებამოსილი პერსონალისთვის." / en: "Allergies, medical notes and the photo are sensitive health data — visible only to you and authorized staff."
- Clearing-a-sensitive-field confirm (EDGE-4): ka: "ალერგიის/სამედიცინო ჩანაწერის წაშლა უსაფრთხოებისთვის მნიშვნელოვანია. გავაგრძელოთ?" / en: "Removing an allergy/medical note is safety-relevant. Continue?"

**Empty / error states:**

- Same validation as create (AC-1): missing/blank name, missing/invalid/future DOB → inline errors, no write.
- Clearing a previously-set allergy/medical note (EDGE-4) is NOT a no-op: a soft confirm is shown (above) and the change is saved + audited (before = prior value reference, after = empty).
- Over-limit free text (EDGE-4): inline reject.
- Ownership violation on save (EDGE-1): rejected by authorization → `/403`; no write.

---

### Archive confirmation

**Entry point:** "Archive" from Child profile view → modal/confirmation step.

**Layout:** Confirmation dialog explaining archive = hidden from normal views but history kept (soft-delete, AC-3/AC-4). Confirm + Cancel.

**Components:**

- Explanatory body text (history-preserved rationale).
- "Archive" (destructive-styled but reversible-by-support) + "Cancel".

**Copy / Labels:**

- Heading — ka: "პროფილის დაარქივება?" / en: "Archive this profile?".
- Body — ka: "ბავშვი დაიმალება სიიდან, მაგრამ ისტორია (მოვლის ჩანაწერები) შენარჩუნდება." / en: "The child will be hidden from your list, but the history (care records) is kept."
- Confirm — ka: "დაარქივება" / en: "Archive". Cancel — ka: "გაუქმება" / en: "Cancel".
- Success toast — ka: "პროფილი დაარქივდა" / en: "Profile archived".

**Empty / error states:**

- Already archived (EDGE-2): neutral idempotent result, no duplicate write/audit — ka: "უკვე დაარქივებულია" / en: "Already archived". Dialog dismisses without error.
- In-care block (AC-5): the archive is refused and routes to Archive-blocked notice instead of completing.

---

### Archive-blocked notice

**Entry point:** Shown when archive is attempted on a child with an open `in_care` custody record (AC-5).

**Layout:** Inline notice within the Archive confirmation (replaces the confirm action) — clear, non-dismissive explanation + the only safe path (release first).

**Components:**

- Warning notice (icon + text, not colour alone).
- Acknowledge/close action; no archive control.

**Copy / Labels:**

- ka: "ბავშვი ამჟამად მოვლაშია — დაარქივებამდე ჯერ უნდა მოხდეს მისი გაყვანა." / en: "This child is currently in care — she must be released before you can archive the profile."
- Close — ka: "გასაგებია" / en: "Got it".

**Empty / error states:**

- This IS a blocking state; no `archived_at` is written (AC-5). The child's care location is NOT exposed beyond "in care" (no Nanuna/room detail to the mother here).

---

### Archived state indicator

**Entry point:** Shown wherever an archived child surfaces in historical record displays (AC-4: hidden from normal views, retrievable for history).

**Layout:** A muted badge on the child header / historical row.

**Components:**

- "Archived" badge (text + muted styling, not colour alone).

**Copy / Labels:**

- Badge — ka: "დაარქივებული" / en: "Archived".
- If self-serve restore is undecided (EDGE-5 / Q-2): no restore control is shown in v1; copy notes restore is via reception/support — ka: "აღსადგენად დაუკავშირდით პერსონალს." / en: "Contact staff to restore."

**Empty / error states:**

- Archived children excluded from default selectable lists (AC-4) — they only appear behind explicit "historical" contexts.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map Journey J1 (Mother onboarding; child-profile management leg). -->

```
[J1 · Mother onboarding — child-profile management leg]

Children list ──▶ Child profile view (/app/children/:childId)
   │  (owner-scoped; non-owner → /403 Forbidden — EDGE-1)
   │
   ├─ "Edit" ─▶ Edit child form (/app/children/:childId/edit)
   │              │  pre-filled; same validation as create
   │              ├─ INVALID ──▶ inline errors, no write (AC-1)
   │              ├─ clearing sensitive field ──▶ soft confirm ──▶ save (audited before/after, EDGE-4)
   │              └─ VALID save ──▶ CHILDREN updated; audit child.updated
   │                                 (sensitive edits: before/after, redacted — AC-2; EDGE-3 non-sensitive also audited)
   │                                    ▼  back to Child profile view (toast)
   │
   └─ "Archive" ─▶ Archive confirmation
                     ├─ child in_care? ──YES──▶ Archive-blocked notice (no archived_at — AC-5)
                     │                              └─ release first (childcare epic §7) then retry
                     ├─ already archived? ──YES──▶ neutral "already archived", no 2nd write (EDGE-2)
                     └─ confirm ──▶ set archived_at (active→archived), audit child.archived (AC-3)
                                      ▼
                              hidden from Children list (AC-4); surfaces only with
                              Archived state indicator in historical record displays
```

## Interaction Details

<!-- WCAG AA, keyboard, loading. -->

- **Keyboard navigation:** Edit form mirrors the create form's tab order. The Archive confirmation is a modal dialog: focus is trapped within it, `Esc` cancels, focus returns to the "Archive" trigger on close. The in-care block and "already archived" results are announced before focus returns.
- **WCAG AA:** all inputs labelled and error-associated (`aria-describedby`, `aria-invalid`); the "Archived" badge and the restricted-section marker convey meaning with text + icon, not colour alone; the destructive "Archive" action is reversible-by-support and clearly explained (no irreversible-delete language, since it is soft-delete); contrast ≥ 4.5:1.
- **Redaction in the UI:** sensitive values are shown only to the authorized owner and always under the restricted-section label. Audit before/after captures *that* and *which* sensitive field changed — the UI never surfaces the raw old value in a confirmation toast or page title; the clearing-a-field confirm names the field ("allergy/medical note") not the value.
- **Loading states:** Save shows inline spinner + disabled button (prevents double-write); Archive confirm shows a pending state while the in-care check + write complete, so the in-care block (AC-5) can surface before any state change.
- **Idempotency surfacing (EDGE-2):** the "already archived" path returns a calm neutral message, not an error — matching the spec's idempotent semantics.
- **Bilingual:** all labels/copy/badges resolve from active locale (ka/en); layout tolerates longer Georgian strings; dates/age locale-aware.
- **Announcements:** save success, archive success, in-care block, and "already archived" each announced via `aria-live="polite"`.

## Open Questions

- **Q-1 (carried from spec):** Right-to-erasure (hard delete) vs archive — a later data-protection decision reconciled with the §M+2 OPEN retention period (§Constraints). v1 UI shows no hard-delete control.
- **Q-2 (carried from spec):** Self-serve restore of an archived child (EDGE-5) — undecided. v1 default: no self-serve restore control; restore is reception/support-only, reflected in the Archived state indicator copy.
- **UX-Q1:** The in-care block exposes only "in care" to the mother (not Nanuna/room). Confirm with product that no further care-location detail should appear to the mother here.

## Decisions Log

- **Reused app_map screens, no new ones.** All five spec flat screens (Child profile view, Edit child form, Archive confirmation, Archive-blocked notice, Archived state indicator) map 1:1 to existing Mother-app Screen Catalog entries and `/app/children/:childId(/edit)` routes. No app_map additions.
- **Archive is presented as reversible-by-support, not destructive-permanent.** Chosen to match the soft-delete model (AC-3) and avoid implying irreversible deletion; rejected hard-delete styling/language.
- **Clearing a sensitive field gets a soft confirm (EDGE-4).** Chosen because losing a known allergy/medical note is safety-relevant; the change is still saved + audited before/after. Rejected treating a blanking as a silent no-op.
- **In-care archive is blocked, not just warned (AC-5).** Chosen to align with §7/§10 safety discipline; no `archived_at` is written until the child is released. The block exposes minimal info ("in care").
- **Ownership violations route to /403 with no leakage (EDGE-1).** Chosen to satisfy §3 tenancy and reveal nothing about the other mother's child.
