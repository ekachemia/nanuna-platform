---
epic_id: epic_notifications
title: Transactional Email
status: ready-for-ba
derived_from: [C12]
service: notifications
source: from_prd.md
created: 2026-06-26
---

# Epic: Transactional Email

## Theme

The single notification channel in v1 — **email** (§M+4). A leaf service that consumes events
from other services and sends/records transactional mail: account verification, booking
confirmations/reminders, and settlement receipts. Nothing depends on it synchronously.

## Proposed stories

### us_email_verification — Send account verification email
On signup, send the verification email whose link `us_mother_signup` (identity) consumes to verify the account.
- **Phase:** §4 Onboarding · **Role:** system · **Entities:** `NOTIFICATIONS` · **Service:** notifications (← identity) · **Confidence:** High

### us_booking_confirmation_email — Booking confirmation & reminder
Send confirmation on booking and a reminder before the appointment.
- **Phase:** §5 Booking · **Role:** system · **Entities:** `NOTIFICATIONS` · **Service:** notifications (← scheduling) · **Confidence:** Medium

### us_receipt_email — Settlement receipt email
On successful settlement, email the mother an itemized receipt.
- **Phase:** §10 Settlement · **Role:** system · **Entities:** `NOTIFICATIONS` · **Service:** notifications (← billing/payments) · **Confidence:** Medium

## Logic of combination

All three realize **C12 — Transactional email**, cohering around `NOTIFICATIONS` and the email
provider integration. Kept as one epic (the delivery mechanism) rather than scattering email
across the triggering epics, so the provider integration, templating, and send-logging are
designed once. Each story is the *delivery* counterpart of a trigger owned elsewhere (identity,
scheduling, billing/payments).
