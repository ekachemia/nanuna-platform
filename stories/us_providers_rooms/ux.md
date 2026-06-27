---
story_id: us_providers_rooms
status: draft
author: ux-planner
created: 2026-06-26
---

# UX Delta — Manage providers & rooms

<!-- This file captures only what changes or is new for this story. Global design system rules live in context/. -->
<!-- Area: Reception / Admin console → Catalog → Providers & Rooms (route /console/catalog/resources). Bilingual ka (primary) + en; WCAG AA. Providers have no logins — reception manages them as bookable resources (§3). -->

## Screen Inventory

### Providers list

**Entry point:** Console nav → Catalog → **Providers & Rooms** (`/console/catalog/resources`); default sub-tab **Providers**. Role `reception_admin`.

**Layout:** Console shell. A two-tab segmented control at top — **Providers · Rooms** — sharing one route. Below the active tab: header row with "Create provider" button, an active/inactive filter, and a table.

**Components:**

- Tab switcher: Providers | Rooms (the two resource types §M+3.1 checks against).
- Active/inactive filter — `All · Active · Inactive` (default `Active`).
- Providers table: Name · Category · Status badge · Row actions (Edit · Deactivate/Reactivate).
- "Create provider" primary button.

**Copy / Labels:**

- Section title: "Providers & Rooms" / "სპეციალისტები და ოთახები".
- Tabs: Providers/"სპეციალისტები", Rooms/"ოთახები".
- Create button: "Create provider" / "ახალი სპეციალისტი".
- Columns: Name/"სახელი", Category/"კატეგორია", Status/"სტატუსი".

**Empty / error states:**

- Empty: "No providers yet" / "სპეციალისტები ჯერ არ არის" + Create button.
- Filter-empty: "No <active|inactive> providers" / "<აქტიური|არააქტიური> სპეციალისტი არ მოიძებნა" + Clear filter.
- Load error: "Couldn't load providers" / "ჩატვირთვა ვერ მოხერხდა" + Retry.

---

### Create / edit provider

**Entry point:** "Create provider" button (create) or row **Edit** action (edit, pre-filled).

**Layout:** Modal/drawer over the Providers tab; single-column form; sticky Cancel/Save footer.

**Components:**

- Name text input (required, EDGE-4).
- Category select — recognised treatment categories (EDGE-2 rejects unrecognised). Note: provider↔service category enforcement at booking is OOS (Q-1), so category here is descriptive metadata only.
- Footer: Cancel · Save.

**Copy / Labels:**

- Title: "New provider" / "ახალი სპეციალისტი" (create) · "Edit provider" / "სპეციალისტის რედაქტირება" (edit).
- Name: "Name" / "სახელი"; Category: "Category" / "კატეგორია".

**Empty / error states:**

- EDGE-4 blank name → inline "Name is required" / "სახელი სავალდებულოა"; no row written.
- EDGE-2 invalid category → "Choose a valid category" / "აირჩიეთ სწორი კატეგორია".
- EDGE-3: duplicate display name is **allowed** — no uniqueness error; rows are distinguished by `id`. (Optional soft hint only: "Another provider has this name" / "მსგავსი სახელი უკვე არსებობს" — informational, never blocking.)
- Save failure: "Couldn't save provider" / "შენახვა ვერ მოხერხდა"; values preserved.

---

### Rooms list

**Entry point:** **Rooms** tab on `/console/catalog/resources`.

**Layout:** Same shell as Providers list; the Rooms tab active.

**Components:**

- Active/inactive filter (default Active).
- Rooms table: Name · Status badge · Row actions (Edit · Deactivate/Reactivate).
- "Create room" primary button.

**Copy / Labels:**

- Create button: "Create room" / "ახალი ოთახი".
- Columns: Name/"დასახელება", Status/"სტატუსი".

**Empty / error states:**

- Empty: "No rooms yet" / "ოთახები ჯერ არ არის" + Create.
- Filter-empty / load error mirror the Providers list copy with "rooms"/"ოთახები".

---

### Create / edit room

**Entry point:** "Create room" (create) or row **Edit** (edit).

**Layout:** Modal/drawer over the Rooms tab; minimal single-field form.

**Components:**

- Name text input (required — rooms have no category, AC-2/AC-3).
- Footer: Cancel · Save.

**Copy / Labels:**

- Title: "New room" / "ახალი ოთახი" · "Edit room" / "ოთახის რედაქტირება".
- Name: "Room name" / "ოთახის დასახელება".

**Empty / error states:**

- EDGE-4 blank name → "Room name is required" / "ოთახის დასახელება სავალდებულოა".
- EDGE-3 duplicate name allowed (same soft-hint behaviour as providers).
- Save failure banner as elsewhere.

---

### Deactivate confirmation

**Entry point:** Row **Deactivate** on an active provider or room (AC-4); destructive.

**Layout:** Focus-trapped confirmation dialog.

**Components:**

- Title + soft-deactivate explanation (D-1: never hard-deleted when referenced).
- **Future-bookings warning (EDGE-1):** when the resource has future `booked` bookings, the dialog lists/counts them and warns the operator they remain and may need rescheduling — deactivation does **not** cascade-cancel them.
- Buttons: Cancel (default focus) · Deactivate (destructive, icon + label).

**Copy / Labels:**

- Title: "Deactivate this <provider|room>?" / "გავხადოთ ეს <სპეციალისტი|ოთახი> არააქტიური?".
- Base body: "It won't be offered for new bookings and is excluded from availability, but existing bookings keep it. You can reactivate later. It is not deleted." / "ის აღარ შემოთავაზდება ახალ ჯავშნებზე და გამოირიცხება ხელმისაწვდომობიდან, თუმცა არსებული ჯავშნები შენარჩუნდება. შესაძლებელია ხელახლა გააქტიურება. ის არ იშლება."
- EDGE-1 warning: "This <provider|room> has {n} upcoming booking(s). They will stay booked — reschedule them if needed." / "ამ <სპეციალისტს|ოთახს> აქვს {n} მომავალი ჯავშანი. ისინი დარჩება — საჭიროების შემთხვევაში გადაანაცვლეთ."
- Confirm: "Deactivate" / "დადასტურება".

**Empty / error states:**

- Confirm failure: inline "Couldn't deactivate" / "ვერ მოხერხდა" + Retry; resource stays active.
- Reactivate (AC-6) is one-click (non-destructive) with a success toast "Reactivated" / "ხელახლა გააქტიურდა".

---

## Flow Diagram

```
Console nav ─▶ Providers & Rooms (/console/catalog/resources)
                  │
            ┌─────┴─────┐
        [Providers]   [Rooms]   (tabs, one route)
            │             │
   ┌────────┼────────┐    └─▶ Rooms list ─▶ (Create/Edit room · Deactivate) — same pattern
   │        │        │
 Create   Row:Edit  Row:Deactivate (active)
   │        │        │
   ▼        ▼        ▼
Create   Edit form  Deactivate confirm (D-1 soft)
 form   (pre-fill)   │  ├─[future bookings]─▶ EDGE-1 warning + count
   │        │        │  confirm ─▶ active=false ─▶ audit *.deactivated ─▶ toast
 validate validate   │           (excluded from availability — AC-4/AC-5)
 ├─EDGE-4 name        └─cancel ─▶ list (unchanged)
 ├─EDGE-2 category
 ├─EDGE-3 dup name = ALLOWED (id-distinct)
 ▼
save ─▶ PROVIDERS/ROOMS row (active=true) ─▶ audit *.created ─▶ list (toast)

Row: Reactivate (inactive) ─▶ active=true ─▶ audit *.reactivated ─▶ toast

Downstream binding: the active providers + rooms here are the resources the slot picker /
  walk-in form check the no-double-book rule (§M+3.1) against — in Journey J2 (Mother books)
  and the J3 spine (walk-in). AC-5 keeps inactive resources out of availability.
```

## Interaction Details

- WCAG AA: contrast ≥ 4.5:1 (≥ 3:1 large/UI); status badges and the destructive action carry text + icon, never colour alone.
- Tab switcher is a proper tablist (`role="tablist"`/`tab`/`tabpanel`), arrow-key navigable, with the active tab reflected in the URL/state so a refresh restores it.
- Keyboard: tables fully tab/arrow navigable; row menus open on Enter/Space; dialogs focus-trapped, Esc cancels, focus returns to the trigger; destructive dialog defaults focus to Cancel.
- Forms: programmatic labels; errors via `aria-describedby` + `aria-live="polite"`; first invalid field focused on submit.
- Loading: skeleton table rows on load; buttons spinner + disabled on submit; success toasts via `aria-live`.
- Bilingual ka-primary; the duplicate-name soft hint (EDGE-3) is informational and must never block save.

## Open Questions

- **Q-1 (carried from spec):** Provider↔service category enforcement at booking — should the slot picker restrict providers to matching service categories, or leave it to operator judgment? Deferred to tech (OOS-2). UX impact: if enforced later, the slot picker (us_book_appointment) gains a provider-by-category filter; the category captured here is the key for that future filter.

## Decisions Log

- **UX-D1: Providers and Rooms share one route via tabs.** Matches app_map's single `/console/catalog/resources` route and keeps the two resources of the §M+3.1 rule side by side. Rejected: two separate nav entries (extra nav weight for closely-related management).
- **UX-D2: Duplicate names allowed, surfaced only as a soft hint.** EDGE-3 pins that rows are id-distinct and duplicate display names must not collide; a blocking uniqueness error would contradict the spec. Rejected: hard uniqueness validation.
- **UX-D3: Deactivate dialog counts future bookings inline (EDGE-1).** The spec requires surfacing future bookings so the operator can reschedule, without cascade-cancelling. Showing the count/list in the confirm gives that visibility at the decision point. Rejected: silent deactivation (hides the reschedule need).
- **UX-D4: Room form is name-only.** Rooms have no category in the spec (AC-2); keeping the form minimal avoids implying a category the data model doesn't carry.
