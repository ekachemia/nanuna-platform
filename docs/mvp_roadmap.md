---
status: scored
scored_at: 2026-06-26
---

# MVP roadmap — Nanuna

> Epic-level release waves produced by `/sdlc-score`. Re-run to refresh after the epic set or UX changes.

## Summary

The MVP is the **complete in-venue visit loop minus in-app payment**: a mother signs up, sets up
her child's profile, books a service, hands the child to a Nanuna (metered custody), and the
visit tab totals everything — with **reception taking payment at the desk** at close. The single
cut is **in-app wallet + auto-charge**, deferred to Wave 2 because its payment processor is
undecided (`blocked_on: stack`) — keeping the MVP launchable without waiting on `/sdlc-research`.

## Scores

| Epic | Value | Effort | Risk | Wave | Depends on |
|---|---|---|---|---|---|
| epic_accounts_identity | 4 | 3 | 2 | MVP | — |
| epic_child_profiles | 5 | 2 | 2 | MVP | epic_accounts_identity |
| epic_childcare_custody | 5 | 4 | 3 | MVP | epic_accounts_identity, epic_child_profiles |
| epic_service_booking | 5 | 4 | 3 | MVP | epic_accounts_identity |
| epic_visit_billing | 5 | 4 | 3 | MVP | epic_accounts_identity (+ scheduling, childcare) |
| epic_notifications | 3 | 2 | 2 | MVP | epic_accounts_identity (+ scheduling, billing) |
| epic_wallet_payments | 4 | 4 | 5 | Wave 2 | epic_visit_billing, payment processor (stack/research) |

## Wave MVP
- `epic_accounts_identity` — the auth gate everything else depends on; signup/login/roles.
- `epic_child_profiles` — the child's allergies/medical profile is core to the safety promise and feeds custody.
- `epic_childcare_custody` — **the wedge**: childcare is what gets a mother through the door; includes metering.
- `epic_service_booking` — **the prize**: the services a mother actually comes to consume.
- `epic_visit_billing` — **the spine** (§1): the single visit tab every charge accrues to; computes the VAT-inclusive total at the desk.
- `epic_notifications` — email **verification** gates signup, so the epic is MVP. (Booking confirmation + receipt are the lower-priority parts and may trail within the wave.)

## Wave 2
- `epic_wallet_payments` — in-app card-on-file + **exactly-once auto-charge** at close + refunds. Deferred because the GEL/PCI processor is undecided; resolve via `/sdlc-research` then `/sdlc-stack`. This is the headline "seamless, automatically paid through the app" upgrade over MVP desk payment.

## Wave 3
- None as distinct epics yet. Wave 3 is reserved for the PRD's explicit **out-of-scope** items if/when they become epics: live video monitoring, native mobile apps, multi-location, memberships/packages, delegated-guardian pickup, loyalty. All deliberately excluded from v1.

## Dependency notes

- **identity precedes everything** — no mother-, reception-, or nanuna-driven flow works without auth + role (§3).
- **child_profiles precedes childcare_custody** — custody reads the child's allergies/medical data (Flow 2).
- **scheduling + childcare feed visit_billing** — `service` and `childcare` line items are produced by those epics and land on the visit (Flows 2 & 3); billing can be built in parallel but integrates after them.
- **billing precedes wallet_payments** — settlement charges the total billing finalizes (Flow 1). Combined with the undecided processor, this puts payments firmly in Wave 2.
- Within the MVP, a sensible build order is: identity → child_profiles → service_booking ∥ childcare_custody → visit_billing → notifications.

## Decisions log

### D-1: In-app wallet + auto-charge wave
**Chosen:** Wave 2 (not MVP)

Rationale (per human): selected "Wave 2 (Recommended)" — MVP launches with the visit tab
computing the total and reception taking payment at the desk; in-app wallet + exactly-once
auto-charge becomes the Wave 2 headline once `/sdlc-research` picks a GEL processor. Avoids
blocking the MVP on the processor decision.

Considered and rejected:
- Payments in MVP (blocks launch on choosing + integrating the processor first).
