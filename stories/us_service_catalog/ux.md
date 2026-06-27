---
story_id: us_service_catalog
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Manage the service catalog

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Area: Reception / Admin console → Catalog → Services (route /console/catalog/services). All copy is bilingual Georgian (ka) + English (en); ka is primary. WCAG AA throughout. -->

## Screen Inventory

### Service catalog list

**Entry point:** Console left-nav → Catalog → **Services** (`/console/catalog/services`). The default landing screen for this story; role `reception_admin`.

**Layout:** Console shell (left nav + top bar) with a single primary content column. Header row: page title + "Create service" primary button (top-right). Below: an active/inactive filter control, then a table of services. Empty state replaces the table when no rows match.

**Components:**

- Active/inactive segmented filter — `All · Active · Inactive` (default `Active`); reflects the AC-4 bookable set.
- Services table, one row per `SERVICES`: columns Name · Category · Duration hint (min) · Price (GEL, VAT-incl.) · Status badge · Row actions.
- Status badge: `Active` (positive) / `Inactive` (muted). Inactive rows are visually de-emphasised but legible (contrast ≥ AA).
- Row actions menu: Edit · Deactivate (active rows) / Reactivate (inactive rows, AC-5).
- "Create service" primary button → opens Create service form.

**Copy / Labels:**

- Title: "Services" / "სერვისები".
- Create button: "Create service" / "ახალი სერვისი".
- Column headers: Name/"დასახელება", Category/"კატეგორია", Duration hint/"ხანგრძლივობა (მინ.)", Price/"ფასი (₾)", Status/"სტატუსი".
- Price shown VAT-inclusive with the GEL symbol ₾ and no separate tax line (§M+1); a sub-label "VAT incl." / "დღგ-ის ჩათვლით".
- Duration column carries a hint affordance: "hint only" / "მხოლოდ მითითება" tooltip (durations are variable per booking, §5).

**Empty / error states:**

- Empty (no services yet): illustration + "No services yet" / "სერვისები ჯერ არ არის" + "Create your first bookable treatment" + Create button.
- Empty (filter excludes all): "No <active|inactive> services" / "<აქტიური|არააქტიური> სერვისი არ მოიძებნა" with a "Clear filter" link.
- Load error: inline error banner "Couldn't load services" / "სერვისების ჩატვირთვა ვერ მოხერხდა" + Retry.

---

### Create service form

**Entry point:** "Create service" button on the catalog list.

**Layout:** Modal dialog (or right-side drawer) over the list. Form fields stacked single-column; sticky footer with Cancel + Save.

**Components:**

- Name text input (required).
- Category select — fixed enum `{hair, nail, facial, wellness}` (AC-1, EDGE-1); never a free-text field, so an invalid category is structurally impossible from the UI, with server-side rejection as backstop.
- Default-duration hint numeric input (minutes) with the "hint only / seeds the booking form" helper text (§5).
- Price input (GEL, VAT-inclusive) — numeric, positive; ₾ prefix; helper "VAT-inclusive — this is the final charged amount" / "დღგ-ის ჩათვლით — საბოლოო თანხა".
- Footer: Cancel (secondary) · Save (primary).

**Copy / Labels:**

- Title: "New service" / "ახალი სერვისი".
- Category options localised: hair/"თმა", nail/"ფრჩხილი", facial/"სახე", wellness/"ველნესი".
- Save: "Create" / "შექმნა".

**Empty / error states:**

- Required-field errors inline under each field on submit: Name "Name is required" / "დასახელება სავალდებულოა"; Category "Choose a category" / "აირჩიეთ კატეგორია".
- Price EDGE-2: zero/negative/non-numeric → "Enter a price greater than 0 (GEL)" / "შეიყვანეთ 0-ზე მეტი ფასი (₾)"; field-level, no row written.
- Submit failure: footer error "Couldn't save service" / "სერვისის შენახვა ვერ მოხერხდა"; form values preserved.

---

### Edit service form

**Entry point:** Row action **Edit** on the catalog list.

**Layout:** Same modal/drawer as Create, pre-filled from the existing row.

**Components:**

- Same fields as Create, pre-populated (Name, Category, Duration hint, Price).
- EDGE-4 informational note shown when the service has future `booked` bookings: a non-blocking inline notice that catalog edits do **not** re-price existing bookings (D-2).
- Footer: Cancel · Save changes.

**Copy / Labels:**

- Title: "Edit service" / "სერვისის რედაქტირება".
- EDGE-4 note: "This service has upcoming bookings. Existing bookings keep their original price — only future bookings use the new price." / "ამ სერვისს აქვს მომავალი ჯავშნები. არსებული ჯავშნები ინარჩუნებენ თავდაპირველ ფასს — ახალი ფასი მხოლოდ ახალ ჯავშნებზე მოქმედებს."
- Save: "Save changes" / "შენახვა".

**Empty / error states:**

- Same validation as Create (Name required, Category enum, Price > 0).
- Save failure banner as in Create.

---

### Deactivate confirmation

**Entry point:** Row action **Deactivate** on an active service (AC-3); the destructive action.

**Layout:** Confirmation dialog (focus-trapped) centred over the list.

**Components:**

- Title + body explaining this is a soft-deactivate, not a hard delete (D-1).
- Body line clarifying historical bookings are preserved and the service simply leaves the bookable list (AC-3, EDGE-3).
- Buttons: Cancel (default focus, safe) · Deactivate (destructive styling, distinguished by more than colour — icon + label).

**Copy / Labels:**

- Title: "Deactivate this service?" / "დავხუროთ ეს სერვისი?".
- Body: "It will no longer be bookable, but past bookings keep it. You can reactivate it later. It is not deleted." / "ის აღარ იქნება დასაჯავშნი, თუმცა წარსული ჯავშნები შენარჩუნდება. შესაძლებელია მოგვიანებით ხელახლა გააქტიურება. ის არ იშლება."
- Confirm button: "Deactivate" / "დახურვა".

**Empty / error states:**

- Confirm failure: dialog inline error "Couldn't deactivate" / "დახურვა ვერ მოხერხდა" + Retry; row stays active.
- Reactivate (AC-5) reuses the row action directly without a confirm dialog (non-destructive) and shows a success toast "Service reactivated" / "სერვისი ხელახლა გააქტიურდა".

---

## Flow Diagram

```
Console nav ─▶ Service catalog list (/console/catalog/services)
                  │  [filter: Active/Inactive/All]
                  │
      ┌───────────┼─────────────────────────────┐
      │           │                             │
  Create btn    Row: Edit                  Row: Deactivate (active)
      │           │                             │
      ▼           ▼                             ▼
 Create form   Edit form (pre-filled)     Deactivate confirm (D-1 soft)
      │           │  └─[future bookings]─▶          │
   validate     EDGE-4 note (non-blocking)   confirm ─▶ active=false ─▶ toast
   ├─invalid──▶ inline errors                  │
   │  (EDGE-1 category / EDGE-2 price)         └─cancel─▶ list (unchanged)
   ▼
  save ─▶ SERVICES row (active=true) ─▶ audit service.created ─▶ list (toast)

  Row: Reactivate (inactive) ─▶ active=true ─▶ audit service.reactivated ─▶ toast

Downstream binding: the Active set here feeds the "Service browse / select" screen of
  Journey J2 (Mother books a service) and the walk-in form (J3 spine) — AC-4 excludes
  inactive services from those pickers.
```

## Interaction Details

- WCAG AA: all text and badges meet ≥ 4.5:1 contrast (≥ 3:1 for large text/UI); status and the destructive action are never conveyed by colour alone (badge text + icon).
- Keyboard nav: list is fully tab-navigable; row action menus open with Enter/Space and are arrow-navigable. Modals/dialogs are focus-trapped, restore focus to the triggering control on close, and close on Esc (Cancel-equivalent).
- The destructive Deactivate dialog defaults focus to the safe Cancel button.
- Forms: every input has a programmatic `<label>`; errors are associated via `aria-describedby` and announced via an `aria-live="polite"` region; the first invalid field receives focus on failed submit.
- Loading states: list shows skeleton rows while fetching; Save/Deactivate buttons show an inline spinner and disable to prevent double-submit; toasts confirm success (`aria-live`).
- Bilingual: labels render per the active locale (ka primary); numeric price uses the ₾ symbol and locale-aware grouping; category enum values are localised display strings over a stable code.

## Open Questions

- **Q-1 (carried from spec):** VAT rate is captured inside the inclusive price. If the 18% rate changes, catalog prices must be re-entered — confirm whether a stored VAT rate is needed for future-proofing. No UI affordance for an explicit VAT-rate field in v1.

## Decisions Log

- **UX-D1: Category as a fixed select, not free text.** Renders the `{hair, nail, facial, wellness}` enum as a localised dropdown so EDGE-1 (invalid category) is unreachable from the UI; server validation remains the backstop. Rejected: free-text + validate (invites typos and untranslated values).
- **UX-D2: Deactivate behind a confirm dialog; Reactivate is one-click.** Deactivation is destructive to the bookable set (AC-3/AC-4) so it gets an explicit confirm explaining the soft-delete (D-1); Reactivate (AC-5) is non-destructive and needs no dialog. Rejected: symmetric confirms (adds friction to the safe action).
- **UX-D3: EDGE-4 surfaced as a non-blocking inline note on Edit.** The spec requires informing, not blocking, the operator that edits don't re-price existing bookings (D-2). Rejected: a blocking modal (contradicts EDGE-4 "not blocked").
