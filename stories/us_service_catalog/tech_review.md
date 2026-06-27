---
story_id: us_service_catalog
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: false
---

# Independent design review — Manage the service catalog

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (create) | yes — Proposed Approach (Create); contract `CreateServiceRequest` | yes — Happy path "Create a service" | ok |
| AC-2 (edit, no re-price) | yes — Proposed Approach (Edit) + D-2 | yes — Happy path "Edit a service" + EDGE-4 boundary | ok |
| AC-3 (deactivate = soft) | yes — Proposed Approach (Deactivate) + invariant | yes — Happy path "Deactivate" + Failure "DELETE never hard-deletes" | ok |
| AC-4 (inactive not bookable) | partial — design states it as an invariant but **enforces in the booking stories** (RISK-1); list filter owned here | partial — list-filter test here; the *booking-time rejection* test is in us_book_appointment/us_walk_in_booking (EDGE-2 there) | ok (see Finding F-1) |
| AC-5 (reactivate) | yes — Proposed Approach (Reactivate) | yes — Happy path "Reactivate" | ok |
| EDGE-1 (invalid category) | yes — Zod + DB enum | yes — Boundary "category outside enum" | ok |
| EDGE-2 (bad price) | yes — Zod + DB CHECK > 0 | yes — Boundary "price 0/neg/non-numeric" + 0.01 boundary | ok |
| EDGE-3 (deactivate w/ bookings) | yes — soft-deactivate, bookings keep service_id | yes — Boundary "deactivating a service that has BOOKINGS" | ok |
| EDGE-4 (edit w/ future bookings) | yes — D-2, informational note | yes — Boundary "editing price/duration w/ future booked" | ok |

## Findings

### F-1 (advisory · traceability) — AC-4 enforcement is split across stories
AC-4 has two halves: (a) "inactive service excluded from the selectable list" and (b) "any attempt
to create a BOOKINGS row against an inactive service is rejected." This story owns (a) and tests it;
half (b) is deliberately delegated to us_book_appointment / us_walk_in_booking (their EDGE-2), and is
covered there with real tests against an inactive sibling-row. The split is correct for the service
boundary (this story does not own the BOOKINGS insert) and is honestly disclosed as RISK-1. No
correctness gap — both halves are covered somewhere — hence advisory, not blocking. I confirmed the
booking stories do carry the matching EDGE-2 rejection test.
**Suggested fix:** none required; optionally cross-link the booking-side EDGE-2 test in this charter so the coverage chain is explicit. **Ref:** AC-4 / RISK-1

### F-2 (advisory · schema) — `updated_at` bump is asserted but not mechanized
The schema says `updated_at` is "bumped on edit" with a `now()` default, but there is no trigger or
explicit `SET updated_at = now()` named in the migration. With Drizzle this is typically set in the
update statement; fine, but the build engine should not rely on the column default (which only fires
on INSERT).
**Suggested fix:** state in the migration/notes that edits set `updated_at = now()` explicitly (no DB
default does this on UPDATE). **Ref:** AC-2 / Schema Changes

## Verdict
**pass** — The contract is sound and fully covered. Sensitivity `false` is correct: catalog rows are
non-PII reference data, no money moves here (the `service` LINE_ITEM is priced by billing at render),
no credentials, no authz change — only reception_admin mutation, guarded by RolesGuard + RLS.
Soft-delete (deactivate-not-drop) is honored, the category enum is constrained at both Zod and DB
layers, and price positivity is double-enforced. Advancing to dev.
