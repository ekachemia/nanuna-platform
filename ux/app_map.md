# App Map

> **Durable, append-only app-level UX map.** Owned exclusively by the UX Planner. Synthesized from
> accumulated per-story flat screens. Synthesis 1 (2026-06-26): batch_1, all 28 v1 stories.

Nanuna is **one web app with three role-scoped areas** (Mother, Reception/Admin console, Nanuna
caregiver) sharing a Public/Auth shell, plus a non-navigable System/Transactional surface (emails
+ headless processes). Auth + role come from the `identity` service; every authed route is
tenant-scoped per §3 (`mother_id` for mothers; operator scope for reception; assigned-children for
nanunas).

---

## Nav Tree

```
Public / Auth  (unauthenticated)
├─ Sign up
├─ Log in
├─ Forgot password → Reset password
└─ Auth notices (verify-email-first · account-locked · email-already-registered · verification result)

Mother app  (role: mother — /app)
├─ My Children            (list · add · profile view · edit · archive)
├─ Book a Service         (browse → slot picker → duration → review → confirmed)
├─ My Bookings           (list · booking detail · cancel · reschedule)
└─ Wallet                (add card · saved card · replace card)

Reception / Admin console  (role: reception_admin; staff section = admin — /console)
├─ Today / Arrivals       (find mother → open visit)
├─ Visit Tab ★            (line items · post café/retail · void item · close visit · settlement outcome)
├─ Childcare              (check-in & auto-assign · pickup/release (PIN/QR) · in-care board · close-blocked notice)
├─ Bookings              (walk-in create · booking detail · cancel/reschedule/no-show)
├─ Children (on behalf)   (find mother · add/edit child at desk)
├─ Catalog
│   ├─ Services
│   ├─ Providers & Rooms
│   └─ Café & Retail items
├─ Payments              (reconciliation · refund)
└─ Staff  (admin only)    (list · create · role change · invite)

Nanuna app  (role: nanuna — /caregiver)
├─ My In-Care Children    (dashboard · empty state)
├─ Child Care Card        (allergies/medical/special needs — read-only)
└─ Log Activity

System / Transactional  (non-navigable)
├─ Emails (rendered)      (verification · booking confirmation · 2h reminder · settlement receipt)
├─ Send-status indicator  (internal NOTIFICATIONS status — support visibility)
└─ Headless processes     (settlement on close · childcare metering on release)

Cross-cutting: Forbidden / not-authorized · Session-expired / re-login  (any area; from us_role_access_control)
Global chrome: App header (brand wordmark · language switcher ქართ|ENG) on every area
```

★ **Visit Tab** is the canonical hub screen — see Screen Catalog for the merged aliases.

**Global chrome / language.** A slim app header sits above every area (Public/Auth, Mother, Reception/Admin, Nanuna) with the brand wordmark on the left and a **language switch button** (ქართ | ENG segmented toggle) on the right. Georgian (`ka`) is the primary/default locale; the switcher flips the whole app between Georgian and English, persists the choice in the `nanuna_locale` cookie (~1yr), and re-renders every screen — Server and Client Components alike — in the active locale. **Every screen in this map renders in the active locale**; all user-visible copy resolves through the shared message catalog rather than being hardcoded. (Delivered by the i18n locale foundation: server `getLocale()` + `LocaleProvider`/`useT` + `LanguageSwitcher` in the app header.)

---

## Screen Catalog

One row per unique screen; `[origin stories]`. Aliases noted where stories named the same screen differently.

### Public / Auth
| Screen | Purpose | Origin |
|---|---|---|
| Sign up | Email + password (+confirm) signup | [us_mother_signup] |
| Email-already-registered notice | Explicit "already registered" + login/reset links | [us_mother_signup] |
| Signup success / check-your-email | Confirms verification email sent; resend | [us_mother_signup] |
| Verification result (success) | Email verified; CTA to log in | [us_mother_signup] |
| Verification result (expired/invalid) | Link expired/invalid + resend | [us_mother_signup] |
| Resend verification | Re-trigger verification email | [us_mother_signup] |
| Log in | Email + password login | [us_mother_login] |
| Login error notice | Generic invalid-credentials | [us_mother_login] |
| Account-locked notice | Too many attempts (~15 min) | [us_mother_login] |
| Verify-email-first notice | Login blocked until verified + resend | [us_mother_login, us_add_wallet] |
| Forgot-password request | Enter email for reset link | [us_mother_login] |
| Reset-link-sent confirmation | Neutral "if an account exists…" | [us_mother_login] |
| Set-new-password | Enter+confirm via reset token | [us_mother_login] |
| Reset result (success/failed) | Password changed / link expired | [us_mother_login] |
| Set-password (staff invitee) | Provisioned staff set first password | [us_staff_accounts] |

### Mother app
| Screen | Purpose | Origin |
|---|---|---|
| Children list | Mother's children + "add child" | [us_create_child_profile] |
| Add child form | Required name+DOB; optional allergies/medical/special-needs/prefs/photo | [us_create_child_profile] |
| Child photo upload | In-form photo pick/capture | [us_create_child_profile] |
| Child profile view | Read view (sensitive-aware); entry to edit/archive | [us_edit_child_profile] |
| Edit child form | Pre-filled edit; inline validation | [us_edit_child_profile] |
| Archive confirmation | Archive (hidden, history kept) | [us_edit_child_profile] |
| Archive-blocked notice | Blocked while child in care | [us_edit_child_profile] |
| Validation error state | Inline required/invalid messages | [us_create_child_profile] |
| Service browse / select | Pick an active treatment | [us_book_appointment] |
| Slot picker | Date/time (30-day horizon) + provider/room availability | [us_book_appointment] |
| Duration adjust | Set variable appointment length | [us_book_appointment] |
| Booking review & confirm | Summary + VAT-inclusive price | [us_book_appointment] |
| Booking confirmed | Success with details | [us_book_appointment] |
| Slot-unavailable notice | §M+3.1 rejection | [us_book_appointment] |
| Booking detail | Booking + cancel/reschedule/no-show actions (role-aware) | [us_cancel_reschedule] |
| Cancel confirmation | Free vs flat fee (24h rule) | [us_cancel_reschedule] |
| Reschedule slot picker | New window; re-checks §M+3.1 | [us_cancel_reschedule] |
| Fee-applied notice | Late-cancel/no-show fee charged at settlement | [us_cancel_reschedule] |
| Add card | Processor-hosted card entry → tokenize | [us_add_wallet] |
| Card saved confirmation | Brand + ••••last4 | [us_add_wallet] |
| Replace card prompt | Confirm replacing card-on-file | [us_add_wallet] |
| Add-card failed | Retry | [us_add_wallet] |

### Reception / Admin console
| Screen | Purpose | Origin |
|---|---|---|
| Today / Arrivals | Find arriving mother → open visit | [us_open_visit] |
| **Visit Tab** (canonical) | Live tab: all line items + actions (post charge, void, close); shows settlement outcome | [us_open_visit, us_post_charges, us_void_line_item, us_close_visit, us_childcare_metering] — aliases: "Open visit / tab", "Open visit / tab review", "Visit tab — childcare line item" |
| Already-open notice | Existing open visit reused | [us_open_visit] |
| Post café/retail charge | Pick CATALOG_ITEMS + qty → post | [us_post_charges] |
| Charge posted confirmation | Line item added | [us_post_charges] |
| Void line item (reason) | Capture required reason + confirm | [us_void_line_item] |
| Voided-item display | Struck-through with reason | [us_void_line_item] |
| Close visit confirmation | Confirm close → finalize → settle | [us_close_visit] |
| Children-still-in-care blocker | Blocks close until released | [us_close_visit, us_childcare_metering] |
| Settlement outcome | Settled vs payment_pending | [us_close_visit, us_settle_visit] |
| Payment-pending alert | Resolve (alt card / manual) | [us_settle_visit] |
| No-card-on-file notice | Mother has no wallet at settle | [us_settle_visit] |
| Child check-in | Pick present child(ren) → check-in on open visit | [us_child_checkin_assign] |
| Auto-assignment result | Which Nanuna each child got (or cap block) | [us_child_checkin_assign] |
| Ratio-cap / no-caregiver block | No under-capacity Nanuna | [us_child_checkin_assign] |
| In-care confirmation | Children now in_care + caregiver + time | [us_child_checkin_assign] |
| Pickup / release | Enter/scan mother PIN/QR for a child | [us_child_release] |
| Confirmation-mismatch block | Refused — not the registered mother | [us_child_release] |
| Release confirmation | Released, check_out_at stamped, metering triggered | [us_child_release] |
| Walk-in create | Reception books on-arrival service | [us_walk_in_booking] |
| No-show confirmation | Mark passed booking no-show + fee | [us_cancel_reschedule] |
| Desk: find/select mother | Locate mother before managing her child | [us_reception_manage_child] |
| Desk: add/edit child | Add/edit on mother's behalf (operator-attributed) | [us_reception_manage_child] |
| Desk: archive confirmation | Archive on behalf (in-care block) | [us_reception_manage_child] |
| Actor/attribution indicator | Change recorded as operator on behalf | [us_reception_manage_child] |
| Service catalog list | Services + active filter | [us_service_catalog] |
| Create/edit service | Name/category/duration-hint/price | [us_service_catalog] |
| Service deactivate confirmation | Soft-deactivate (not hard delete) | [us_service_catalog] |
| Providers list / create/edit | Manage providers | [us_providers_rooms] |
| Rooms list / create/edit | Manage rooms | [us_providers_rooms] |
| Resource deactivate confirmation | Soft-deactivate (warns of future bookings) | [us_providers_rooms] |
| Café/retail catalog list | Items + active filter | [us_cafe_retail_catalog] |
| Café/retail item create/edit | kind/name/price/active | [us_cafe_retail_catalog] |
| Café/retail deactivate confirmation | Keep referenced items | [us_cafe_retail_catalog] |
| Reconciliation list | PAYMENTS + REFUNDS | [us_payment_reconciliation] |
| Reconciliation filters | Date / status | [us_payment_reconciliation] |
| Daily totals summary | Charged/refunded/net GEL; pending separate | [us_payment_reconciliation] |
| Settled payment detail | Refundable balance + refund action | [us_refund] |
| Issue refund (full/partial) | Full or amount/line item + reason | [us_refund] |
| Refund confirmation / failed | Issued / processor declined retry | [us_refund] |
| Refund-not-allowed notice | Not settled → use void | [us_refund] |
| Staff list | Staff + roles (admin) | [us_staff_accounts] |
| Create-staff form | Email + role (reception_admin/nanuna) | [us_staff_accounts] |
| Role-change control | Change a staff role | [us_staff_accounts] |
| Invite-sent confirmation | Set-password invite emailed | [us_staff_accounts] |

### Nanuna app
| Screen | Purpose | Origin |
|---|---|---|
| Nanuna dashboard | List of assigned in_care children | [us_nanuna_dashboard] |
| Child care card | One child's allergies/medical/special-needs (read-only) | [us_nanuna_dashboard] |
| Log care activity | Add an activity-log note | [us_nanuna_dashboard] |
| Nanuna empty state | No children in care | [us_nanuna_dashboard] |

### System / Transactional (non-navigable)
| Screen | Purpose | Origin |
|---|---|---|
| Verification email (rendered) | Single-use 24h verify link | [us_email_verification] |
| Booking confirmation email | Booking details | [us_booking_confirmation_email] |
| Booking reminder email | Sent 2h before appointment | [us_booking_confirmation_email] |
| Settlement receipt email | Itemized VAT-inclusive receipt (GEL) | [us_receipt_email] |
| Send-status indicator (internal) | NOTIFICATIONS queued/sent/failed | [us_email_verification, us_booking_confirmation_email, us_receipt_email] |
| (headless) Settlement | Exactly-once charge on close (§M+3.4) — no UI | [us_settle_visit] |
| (headless) Childcare metering | Meters on release (§8) — no UI | [us_childcare_metering] |

### Cross-cutting
| Screen | Purpose | Origin |
|---|---|---|
| Forbidden / not-authorized | Failed role/tenant-scope check | [us_role_access_control] |
| Session-expired / re-login | Unauthenticated/expired | [us_role_access_control] |
| Global app header + language switcher | Slim top bar on every area (brand wordmark left, ქართ \| ENG toggle right); switches the whole app between Georgian and English and remembers the choice (`nanuna_locale` cookie, ~1yr). | [i18n locale foundation] |

---

## Journeys

**J1 — Mother onboarding.** Sign up → *Verification email* → Verification success → Log in →
(Add child profile · Add card to wallet). Branches: email-already-registered → Log in; unverified
login attempt → Verify-first → Resend.
*Stories: us_mother_signup, us_email_verification, us_mother_login, us_create_child_profile, us_add_wallet.*

**J2 — Mother books a service.** Log in → Service browse → Slot picker → Duration adjust →
Review & confirm → Booking confirmed → *Confirmation email* → *2h reminder email*. Branch:
slot taken → Slot-unavailable (§M+3.1).
*Stories: us_book_appointment, us_booking_confirmation_email.*

**J3 — Reception visit lifecycle (the spine, §1).** Today/Arrivals → Open Visit → [Child check-in
→ auto-assign Nanuna] → [services rendered / Walk-in create] → Post café/retail charges →
[Pickup/release via PIN/QR → metering → childcare line item] → Visit Tab review → Close visit
(blocked if any child still in care) → Settlement (exactly-once) → *Receipt email*. Branches:
ratio cap reached → block; release mismatch → block; settle fails → Payment-pending alert.
*Stories: us_open_visit, us_child_checkin_assign, us_walk_in_booking, us_post_charges, us_child_release, us_childcare_metering, us_void_line_item, us_close_visit, us_settle_visit, us_receipt_email.*

**J4 — Cancellation / reschedule.** My Bookings → Booking detail → Cancel (free vs fee per 24h
rule) | Reschedule (re-checks §M+3.1) | reception No-show → Fee-applied notice.
*Stories: us_cancel_reschedule.*

**J5 — Nanuna care.** Log in → Nanuna dashboard (assigned in_care) → Child care card → Log
activity. Empty state when none in care.
*Stories: us_nanuna_dashboard.*

**J6 — Refund (post-settlement).** Reconciliation/Settled payment detail → Issue refund
(full/partial) + reason → Refund confirmation. Branch: not settled → use void (us_void_line_item).
*Stories: us_refund, us_payment_reconciliation.*

**J7 — Staff provisioning (admin).** Staff list → Create-staff (email+role) → Invite-sent →
*invite email* → Set-password (invitee). Also role-change.
*Stories: us_staff_accounts.*

**J8 — Reception manages a child on behalf.** Desk: find mother → Desk: add/edit child
(operator-attributed). Feeds J3.
*Stories: us_reception_manage_child.*

---

## Route Map

Guards: `auth` = logged in; `verified` = email verified; `role:x` = role required.

### Public / Auth
| Route | Screen | Guard |
|---|---|---|
| `/signup` | Sign up | — |
| `/login` | Log in | — |
| `/verify/:token` | Verification result | — |
| `/verify/resend` | Resend verification | — |
| `/forgot` | Forgot-password request | — |
| `/reset/:token` | Set-new-password | — |
| `/staff/accept/:token` | Set-password (staff invitee) | — |

### Mother app (`auth, verified, role:mother`)
| Route | Screen |
|---|---|
| `/app/children` | Children list |
| `/app/children/new` | Add child form |
| `/app/children/:childId` | Child profile view |
| `/app/children/:childId/edit` | Edit child form |
| `/app/book` | Service browse / select |
| `/app/book/:serviceId/slot` | Slot picker → duration → review |
| `/app/bookings` | My Bookings |
| `/app/bookings/:bookingId` | Booking detail (cancel/reschedule) |
| `/app/wallet` | Wallet (add/replace card) |

### Reception / Admin console (`auth, role:reception_admin`; `*/staff` = `role:admin`)
| Route | Screen |
|---|---|
| `/console/today` | Today / Arrivals |
| `/console/visits/:visitId` | **Visit Tab** (post charge, void, close, settlement) |
| `/console/childcare` | In-care board |
| `/console/childcare/checkin` | Child check-in & auto-assign |
| `/console/childcare/release` | Pickup / release (PIN/QR) |
| `/console/bookings` | Bookings list |
| `/console/bookings/new` | Walk-in create |
| `/console/bookings/:bookingId` | Booking detail (cancel/reschedule/no-show) |
| `/console/children` | Desk: find/select mother → add/edit on behalf |
| `/console/catalog/services` | Service catalog |
| `/console/catalog/resources` | Providers & Rooms |
| `/console/catalog/cafe-retail` | Café & Retail items |
| `/console/payments` | Reconciliation |
| `/console/payments/:paymentId/refund` | Issue refund |
| `/console/staff` | Staff list (`role:admin`) |
| `/console/staff/new` | Create-staff (`role:admin`) |

### Nanuna app (`auth, role:nanuna`)
| Route | Screen |
|---|---|
| `/caregiver` | Nanuna dashboard (in_care) |
| `/caregiver/child/:childId` | Child care card + Log activity |

### Cross-cutting
| Route | Screen |
|---|---|
| `/403` | Forbidden / not-authorized |
| `/login?expired=1` | Session-expired / re-login |

---

## Screen↔Endpoint Bindings

Filled from service-doc API surfaces where known; `TBD` = resolve in `/sdlc-tech`. Endpoints are
namespaced by owning service (`identity`, `profiles`, `scheduling`, `childcare`, `billing`, `payments`).

| Screen | Reads | Writes |
|---|---|---|
| Sign up | — | `POST /v1/identity/signup` |
| Verification result | — | `GET /v1/identity/verify/:token` |
| Resend verification | — | `POST /v1/identity/verify/resend` |
| Log in | — | `POST /v1/identity/login` |
| Forgot / Set-new-password | — | `POST /v1/identity/password/forgot`, `POST /v1/identity/password/reset` (TBD names) |
| Set-password (staff invitee) | — | `POST /v1/identity/staff/accept` (TBD) |
| Children list | `GET /v1/profiles/children` | — |
| Add / Edit child | `GET /v1/profiles/children/:id` | `POST/PATCH /v1/profiles/children`, photo upload (Supabase storage) TBD |
| Archive child | — | `PATCH /v1/profiles/children/:id` (archive) |
| Service browse | `GET /v1/scheduling/services` | — |
| Slot picker | `GET /v1/scheduling/availability` (TBD) | — |
| Booking review/confirm | `GET /v1/scheduling/services/:id` | `POST /v1/scheduling/bookings` |
| Booking detail (cancel/reschedule) | `GET /v1/scheduling/bookings/:id` | `POST /v1/scheduling/bookings/:id/cancel`, `/reschedule`, `/no-show` (TBD) |
| Wallet (add/replace) | `GET /v1/payments/wallet` (TBD) | `POST /v1/payments/wallet` (tokenize) |
| Today / Arrivals | `GET /v1/billing/visits?status=open` (TBD) | — |
| Visit Tab | `GET /v1/billing/visits/:id` | `POST /v1/billing/visits/:id/line-items`, `/line-items/:id/void`, `/close` (TBD) |
| Open visit | `GET /v1/billing/visits?mother=…` | `POST /v1/billing/visits` |
| Post café/retail | `GET /v1/billing/catalog-items` | `POST /v1/billing/visits/:id/line-items` |
| Child check-in & assign | `GET /v1/profiles/children/:id` | `POST /v1/childcare/custody` (check-in + auto-assign) |
| Pickup / release | `GET /v1/childcare/custody/:id` | `POST /v1/childcare/custody/:id/release` (PIN/QR) |
| Nanuna dashboard / care card | `GET /v1/childcare/custody?nanuna=me` | `POST /v1/childcare/custody/:id/activity` (TBD) |
| Close visit / Settlement outcome | `GET /v1/billing/visits/:id` | `POST /v1/billing/visits/:id/close` → `payments` settle (event) |
| Settlement (headless) | — | `payments` exactly-once charge (idempotency=visit) |
| Reconciliation | `GET /v1/payments?…`, `GET /v1/payments/refunds?…` | — |
| Issue refund | `GET /v1/payments/:id` | `POST /v1/payments/:id/refund` |
| Catalog (services/resources/cafe-retail) | `GET …` | `POST/PATCH …` (deactivate) |
| Staff list / create | `GET /v1/identity/staff` (TBD) | `POST /v1/identity/staff`, `PATCH /v1/identity/staff/:id/role` |
| Transactional emails | consume domain events (identity/scheduling/billing/payments) | `notifications` send + log |
| Forbidden / Session-expired | — | — (client-side from 401/403) |
