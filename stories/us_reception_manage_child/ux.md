---
story_id: us_reception_manage_child
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Reception manages a child profile at the desk

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Bilingual: every label/copy string ships in Georgian (ka) + English (en). WCAG AA throughout. -->
<!-- SENSITIVE child health data (allergies, medical_notes, photo) — restricted display + redaction per §4 / §M+2. -->
<!-- Reception console area (role: reception_admin, /console). Operator acts ON BEHALF of a mother; AUDIT_LOG actor = the operator, never the mother (§M+2). Cross-refs app_map Journey J8. -->

## Screen Inventory

<!-- Expands the spec § Flat Screens. Cross-refs ux/app_map.md Screen Catalog (Reception / Admin console) + Route Map. -->

### Desk: find/select mother

**Entry point:** Reception console nav → "Children (on behalf)" (`/console/children`). Also reachable from the §7 check-in flow when a child has no profile yet. First step of J8 — the operator must locate and explicitly confirm the target mother before any child write (EDGE-1).

**Layout:** Search region at top (search mothers by name / phone / email), results list below; selecting a result reveals an explicit confirmation step (selected mother summary) before proceeding to manage children.

**Components:**

- Mother search input + results list (name + a disambiguator such as masked phone).
- Selected-mother confirmation card with explicit "This is the right mother" confirm.
- Once confirmed: that mother's children (active) + "Add child on her behalf" action; each child row → Desk: edit child form.
- Persistent on-behalf-of context chip showing the selected mother (anchors the whole flow).

**Copy / Labels:**

- Area title — ka: "ბავშვები (მშობლის სახელით)" / en: "Children (on behalf)".
- Search — ka: "მოძებნეთ დედა (სახელი / ტელეფონი / ელფოსტა)" / en: "Find a mother (name / phone / email)".
- Confirm selection — ka: "დადასტურება: ეს არის სწორი დედა" / en: "Confirm: this is the right mother".
- On-behalf chip — ka: "მუშაობთ {mother} -ის სახელით" / en: "Acting on behalf of {mother}".
- Add — ka: "ბავშვის დამატება მისი სახელით" / en: "Add child on her behalf".

**Empty / error states:**

- No search results: ka: "დედა ვერ მოიძებნა." / en: "No mother found." With guidance that the mother account must exist first (EDGE-2 / OOS-3) — ka: "ანგარიში ჯერ უნდა შეიქმნას." / en: "The account must be created first." (no account-creation here).
- Non-operator requester (a mother / a nanuna reaching this route — AC-4, EDGE-5): route resolves to Forbidden / not-authorized (`/403`); no mother data shown.
- No child confirmed before any write (EDGE-1): the Add/Edit actions stay disabled until a mother is explicitly confirmed.

---

### Desk: add child form

**Entry point:** "Add child on her behalf" from Desk: find/select mother (after a mother is confirmed).

**Layout:** Identical field structure to the mother self-service Add child form (required: name, DOB; optional sensitive care group with sensitivity banner; photo control) — wrapped with the persistent on-behalf-of context chip and the Actor/attribution indicator.

**Components:**

- Same inputs/validation as `us_create_child_profile` (name, DOB required; allergies/medical/special-needs/preferences/photo optional; counters; sensitivity banner). AC-3 mandates parity.
- On-behalf chip (target mother) + Actor/attribution indicator (operator recorded as actor).
- "Save" / "Cancel".

**Copy / Labels:**

- Reuses the create form labels (ka/en) from `us_create_child_profile`.
- Attribution note — ka: "ცვლილება დაფიქსირდება თქვენი (ოპერატორის) სახელით, {mother} -ის ნაცვლად." / en: "This change is recorded as you (the operator), acting for {mother}."
- Save — ka: "შენახვა" / en: "Save".

**Empty / error states:**

- Same validation as self-service (AC-3): missing/blank name, missing/invalid/future DOB → inline errors, no `CHILDREN` row.
- Over-limit free text → inline reject.
- `mother_id` is the **target mother's** id (AC-1) — never the operator's; the operator id is recorded as the audit actor only (EDGE-4: actor from session, never client-supplied).
- Wrong mother risk (EDGE-1): the on-behalf chip stays visible so the operator can catch a mis-attach before saving.

---

### Desk: edit child form

**Entry point:** A child row from the confirmed mother's children → edit (`/console/children`, edit state). Pre-filled (AC-2).

**Layout:** Same as the mother self-service Edit child form, pre-filled, wrapped with the on-behalf chip + Actor/attribution indicator.

**Components:**

- Pre-filled fields + same validation as create/edit; photo replace/remove.
- Sensitivity banner; restricted display of sensitive values (shown to the authorized operator, labelled restricted).
- Clearing-a-sensitive-field soft confirm (mirrors `us_edit_child_profile` EDGE-4).
- "Save changes" / "Cancel".

**Copy / Labels:**

- Reuses the edit form labels (ka/en) from `us_edit_child_profile`.
- Attribution note (same as Desk: add child form).

**Empty / error states:**

- Editing a child not belonging to the confirmed mother, or by a non-operator (AC-4, EDGE-5): rejected by authorization → `/403`; no read/write.
- Concurrent mother+reception edit (EDGE-3): last-write applies; both changes audited with distinct actors. UI shows a gentle "this profile changed while you were editing — review before saving" notice if a stale-read is detected (concrete conflict handling = tech, Q-2).
- Sensitive edits audited before/after with operator as actor (AC-2), values redacted.

---

### Desk: archive confirmation

**Entry point:** "Archive" on a child from the confirmed mother's children.

**Layout:** Same archive confirmation dialog as self-service (soft-delete explanation, history kept), wrapped with the Actor/attribution indicator; same in-care block (AC-5).

**Components:**

- Explanatory body (soft-delete, history preserved).
- In-care block path (release first) — identical to `us_edit_child_profile` AC-5.
- "Archive" / "Cancel"; attribution note.

**Copy / Labels:**

- Reuses archive copy (ka/en) from `us_edit_child_profile`.
- In-care block — ka: "ბავშვი ამჟამად მოვლაშია — დაარქივებამდე ჯერ უნდა მოხდეს მისი გაყვანა." / en: "This child is currently in care — she must be released before the profile can be archived."
- Attribution note (operator as actor).

**Empty / error states:**

- In-care (AC-5): refused, no `archived_at`; routes to the block notice.
- Already archived (mirrors `us_edit_child_profile` EDGE-2): neutral idempotent result, no duplicate write/audit.
- Archive actor recorded as the operator (AC-5 / §M+2).

---

### Actor/attribution indicator

**Entry point:** Persistent across every desk create/edit/archive screen once a mother is confirmed — makes the on-behalf attribution unmistakable (D-1).

**Layout:** A persistent banner/chip pairing: (1) on-behalf-of {mother} and (2) "recorded as you, the operator".

**Components:**

- On-behalf-of chip (target mother).
- Operator-as-actor note.

**Copy / Labels:**

- ka: "მუშაობთ {mother} -ის სახელით · ცვლილება დაფიქსირდება თქვენი სახელით (ოპერატორი)." / en: "Acting for {mother} · the change is recorded as you (operator)."

**Empty / error states:**

- Never shows a client-supplied actor: the operator identity is always derived from the authenticated session (EDGE-4) — the indicator reflects the session operator, not any editable field.

---

## Flow Diagram

<!-- ASCII happy path + error branches. Cross-refs app_map Journey J8 (Reception manages a child on behalf) → feeds J3 (visit/check-in). -->

```
[J8 · Reception manages a child on behalf — feeds J3 check-in (§7)]

Console nav → "Children (on behalf)" (/console/children)
        ▼
Desk: find/select mother  (search name/phone/email)
   │  non-operator requester ──▶ /403 Forbidden (AC-4, EDGE-5)
   │  no mother account ──▶ "create account first" (EDGE-2 / OOS-3, out of scope)
   └─ select + EXPLICIT confirm target mother (EDGE-1)
        │  [on-behalf chip + Actor/attribution indicator now persistent]
        │
        ├─ "Add child on her behalf" ─▶ Desk: add child form
        │       │ same fields/validation/sensitivity as self-service (AC-3)
        │       ├─ INVALID ──▶ inline errors, no write
        │       └─ VALID ──▶ CHILDREN row, mother_id = TARGET mother (AC-1)
        │                     audit child.created, actor = OPERATOR, sensitive redacted (AC-1, EDGE-4)
        │                        ▼ child now available to §7 check-in (feeds J3)
        │
        ├─ child row → Desk: edit child form (pre-filled)
        │       │ concurrent mother+reception edit → last-write + dual-actor audit (EDGE-3)
        │       ├─ non-owner mother / nanuna ──▶ /403 (AC-4, EDGE-5)
        │       └─ VALID save ──▶ CHILDREN updated; audit child.updated before/after,
        │                          actor = OPERATOR, sensitive redacted (AC-2)
        │
        └─ child row → Desk: archive confirmation
                ├─ in_care? ──YES──▶ in-care block, no archived_at (AC-5)
                ├─ already archived? ──▶ neutral idempotent (EDGE-2)
                └─ confirm ──▶ archived_at set; audit child.archived, actor = OPERATOR (AC-5)
```

## Interaction Details

<!-- WCAG AA, keyboard, loading. -->

- **Confirm-before-act gate (EDGE-1):** the Add/Edit/Archive actions are disabled until a target mother is explicitly selected AND confirmed; this is the primary guard against mis-attaching a child to the wrong `mother_id`. The on-behalf chip stays visible through every subsequent step so a mis-selection is catchable before save.
- **Keyboard navigation:** desk search is keyboard-operable (type → arrow through results → Enter to select → Enter on the confirm card). Forms reuse the self-service tab order. Archive is a focus-trapped modal (`Esc` cancels, focus returns to trigger).
- **WCAG AA:** all inputs labelled + error-associated; the attribution indicator and restricted-section markers use text + icon (not colour alone); contrast ≥ 4.5:1; the persistent on-behalf chip is exposed to assistive tech as a landmark/status so a screen-reader operator always knows whose child they are editing.
- **Redaction in the UI:** the operator is an authorized reader (§4/§7) so sees sensitive values, always under the restricted-section label; audit captures *that* and *which* sensitive field changed (before/after), values redacted (§M+2). Nothing sensitive appears in toasts, titles, or URLs. The operator id for the audit actor is taken from the session, never from any visible/editable field (EDGE-4).
- **Loading states:** mother search debounced with a results spinner; Save shows inline spinner + disabled button (no double-write); Archive shows a pending state so the in-care check can surface the block before any state change.
- **Concurrency surfacing (EDGE-3):** if the profile changed since it was loaded, a non-destructive "this profile changed — review before saving" notice appears; the exact policy (optimistic concurrency vs last-write) is a tech decision (Q-2).
- **Bilingual:** all labels/copy/chips resolve from active locale (ka/en); the `{mother}` interpolation tolerates Georgian name formatting; layout tolerates longer Georgian strings.
- **Announcements:** mother-confirmed, save success, archive success, in-care block, and `/403` denials each announced via `aria-live="polite"`.

## Open Questions

- **Q-1 (carried from spec):** Re-parenting / fixing a mis-attached child (EDGE-1) — the exact mechanism to move a child to the correct mother and how it is audited is deferred to tech. The UI mitigates with the confirm-before-act gate but offers no re-parent control in v1.
- **Q-2 (carried from spec):** Concurrent-edit conflict handling between reception and the mother (EDGE-3) — optimistic concurrency vs last-write is a tech decision; the UI shows a stale-read notice but the policy is TBD.
- **UX-Q1:** Mother-search disambiguators — confirm with product/privacy which identifiers reception may see in results (full vs masked phone/email) to balance findability against exposure.

## Decisions Log

- **Reused app_map screens, no new ones.** All five spec flat screens (Desk: find/select mother, Desk: add child, Desk: edit child, Desk: archive confirmation, Actor/attribution indicator) map 1:1 to the Reception/Admin console Screen Catalog entries originating from this story, on `/console/children`. Aligns with app_map Journey J8. No app_map additions.
- **Explicit mother-confirmation gate before any write (EDGE-1).** Chosen as the core UX guard against mis-attribution to the wrong `mother_id`; rejected an inline "select-as-you-type then immediately edit" flow that makes mis-selection too easy.
- **Persistent on-behalf + operator-as-actor indicator (D-1).** Chosen so the §M+2 attribution (operator is the audit actor, not the mother) is unmistakable on every desk screen; rejected a one-time-only banner that scrolls away.
- **Field/validation/sensitivity parity with self-service (D-2, AC-3).** Reuse the create/edit form UX from `us_create_child_profile` / `us_edit_child_profile` verbatim to prevent drift between desk and self-service paths.
- **Operator id never client-supplied (EDGE-4).** The attribution indicator reflects the session operator only; no editable actor field exists in the UI.
- **Account-creation stays out (EDGE-2 / OOS-3).** When no mother account exists, the desk surfaces guidance to create the account elsewhere (identity) rather than offering creation here.
