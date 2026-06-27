---
epic_id: epic_visit_billing
title: Visit & Billing
status: ready-for-ba
derived_from: [C5, C8, C10]
service: billing
source: from_prd.md
created: 2026-06-26
---

# Epic: Visit & Billing

## Theme

The **visit spine** (§1): one open `VISIT` per mother that every charge accrues to as
`LINE_ITEMS` (service, childcare, café, retail), plus the café/retail catalog and pre-settlement
voids. Billing computes *what is owed* (VAT-inclusive); the actual charge is collected by
[epic_wallet_payments](epic_wallet_payments.md) at close.

## Proposed stories

### us_open_visit — Open the single visit on arrival
`reception_admin` opens a visit when the mother arrives; at most one open visit per mother, enforced under concurrency (§M+3.2).
- **Phase:** §6 Arrival & visit open · **Role:** reception_admin · **Entities:** `VISITS` · **Service:** billing · **Confidence:** High

### us_close_visit — Close visit & finalize the tab
`reception_admin` closes the visit; billing finalizes all non-voided line items into a VAT-inclusive total and triggers settlement (§10).
- **Phase:** §10 Settlement · **Role:** reception_admin · **Entities:** `VISITS`, `LINE_ITEMS` · **Service:** billing (→ payments) · **Confidence:** High

### us_cafe_retail_catalog — Manage café & retail catalog
`reception_admin` maintains café and retail priced items (`CATALOG_ITEMS`).
- **Phase:** §9 Café & retail · **Role:** reception_admin · **Entities:** `CATALOG_ITEMS` · **Service:** billing · **Confidence:** Medium

### us_post_charges — Post charges to the tab
`reception_admin` posts café/retail (and service) line items to the mother's open visit.
- **Phase:** §9 Café & retail · **Role:** reception_admin · **Entities:** `LINE_ITEMS` · **Service:** billing · **Confidence:** Medium

### us_void_line_item — Void a line item pre-settlement
`reception_admin` voids/corrects a line item before settlement; audited with before/after (§M+2).
- **Phase:** §10 Settlement · **Role:** reception_admin · **Entities:** `LINE_ITEMS` · **Service:** billing · **Confidence:** Medium

## Logic of combination

`us_open_visit` + `us_close_visit` realize **C5 — Visit lifecycle**; `us_cafe_retail_catalog` +
`us_post_charges` realize **C8 — Café & retail charges**; `us_void_line_item` realizes the void
half of **C10**. Grouped because all center on the `VISITS`/`LINE_ITEMS` spine. The
single-open-visit golden race (§M+3.2) is the shared invariant; refunds (the other half of C10)
live with money movement in [epic_wallet_payments](epic_wallet_payments.md).
