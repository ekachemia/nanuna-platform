# from_prd.md — Curator record (top-down from context/prd.md)

> Re-runnable record of the top-down epic/story derivation produced by `/sdlc-epic` on
> 2026-06-26 from `context/prd.md` §High-level capabilities. Each story traces to a capability
> (C1–C12). Regenerating `/sdlc-epic` (top-down) overwrites this file.

**Source:** `context/prd.md` · **Capabilities:** C1–C12 · **Epics:** 7 · **Stories:** 28

| Epic | Story | derived_from | Service | Confidence |
|---|---|---|---|---|
| epic_accounts_identity | us_mother_signup | C1, C12 | identity | High |
| epic_accounts_identity | us_mother_login | C1 | identity | High |
| epic_accounts_identity | us_staff_accounts | C1 | identity | Medium |
| epic_accounts_identity | us_role_access_control | C1 | identity | Medium |
| epic_child_profiles | us_create_child_profile | C2 | profiles | High |
| epic_child_profiles | us_edit_child_profile | C2 | profiles | Medium |
| epic_child_profiles | us_reception_manage_child | C2 | profiles | Medium |
| epic_service_booking | us_service_catalog | C3 | scheduling | High |
| epic_service_booking | us_providers_rooms | C3 | scheduling | Medium |
| epic_service_booking | us_book_appointment | C4 | scheduling | High |
| epic_service_booking | us_walk_in_booking | C4 | scheduling | Medium |
| epic_service_booking | us_cancel_reschedule | C4 | scheduling | Medium |
| epic_childcare_custody | us_child_checkin_assign | C6 | childcare | High |
| epic_childcare_custody | us_child_release | C6 | childcare | High |
| epic_childcare_custody | us_childcare_metering | C7 | childcare | High |
| epic_childcare_custody | us_nanuna_dashboard | C11 | childcare | Medium |
| epic_visit_billing | us_open_visit | C5 | billing | High |
| epic_visit_billing | us_close_visit | C5, C9 | billing | High |
| epic_visit_billing | us_cafe_retail_catalog | C8 | billing | Medium |
| epic_visit_billing | us_post_charges | C8 | billing | Medium |
| epic_visit_billing | us_void_line_item | C10 | billing | Medium |
| epic_wallet_payments | us_add_wallet | C9 | payments | High (blocked-on-stack) |
| epic_wallet_payments | us_settle_visit | C9 | payments | High (blocked-on-stack) |
| epic_wallet_payments | us_refund | C10 | payments | Medium |
| epic_wallet_payments | us_payment_reconciliation | C9 | payments | Low |
| epic_notifications | us_email_verification | C12 | notifications | High |
| epic_notifications | us_booking_confirmation_email | C12 | notifications | Medium |
| epic_notifications | us_receipt_email | C12 | notifications | Medium |

## Cross-epic dependencies (not duplicates)

- `us_email_verification` (notifications, delivery) ⇄ `us_mother_signup` (identity, account/verification state)
- `us_close_visit` (billing finalizes total) → `us_settle_visit` (payments charges)
- `us_childcare_metering` (childcare) writes a `LINE_ITEM` owned by billing
- `us_booking_confirmation_email` / `us_receipt_email` consume scheduling / billing events

## Open decisions affecting scope

- Nanuna-to-child ratio number (§7) — affects `us_child_checkin_assign`
- Cancellation window + fee values (§5) — affect `us_cancel_reschedule`
- Payment processor (§M+4) — gates `us_add_wallet`, `us_settle_visit` (blocked-on-stack)
