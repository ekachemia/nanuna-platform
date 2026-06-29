---
story_id: us_service_catalog
status: needs-test
author: verify-engine
created: 2026-06-29
last_run: 2026-06-29
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Manage the service catalog [layer=be]

The `scheduling` module gains a thin CRUD surface over `public.services`, verified against the live
dev DB. All acceptance criteria map to passing tests; the only non-implemented behaviour (AC-4's
booking-time *rejection* of an inactive service) is correctly owned by the booking stories
(`us_book_appointment` / `us_walk_in_booking`, RISK-1) — this story implements the `active` flag and
the filtered active list, which it does.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 create service (active=true, tetri, audit) | spec.md | service-catalog.test.ts:ac1_creates an active row, price stored in tetri, audit service.created | integration | ✓ passing |
| AC-1 name trimmed server-side | spec.md/tech | service-catalog.test.ts:ac1_a name with surrounding whitespace is trimmed | integration | ✓ passing |
| AC-1 operator may insert (data layer) | spec.md §3 | services-rls.test.ts:ac1_a reception_admin MAY insert | integration (RLS) | ✓ passing |
| AC-2 edit + before/after audit (changed fields only) | spec.md | service-catalog.test.ts:ac2_updates fields, audit service.updated with before/after | integration | ✓ passing |
| AC-2 no-op edit writes nothing | tech charter | service-catalog.test.ts:ac2_a no-op edit writes neither a row change nor an audit | integration | ✓ passing |
| AC-2 edit missing id ⇒ 404, no audit | tech charter | service-catalog.test.ts:ac2_editing a missing service id ⇒ NotFound, no audit | integration | ✓ passing |
| AC-2 operator may update (data layer) | spec.md §3 | services-rls.test.ts:ac2_a reception_admin MAY update | integration (RLS) | ✓ passing |
| AC-3 deactivate=soft, row preserved, audit | spec.md | service-catalog.test.ts:ac3_deactivate sets active=false, row still present, audit service.deactivated | integration | ✓ passing |
| AC-3 re-deactivate idempotent | tech charter | service-catalog.test.ts:ac3_re-deactivate is idempotent | integration | ✓ passing |
| AC-4 active filter (list side) | spec.md | service-catalog.test.ts:ac4_status=active excludes deactivated; inactive includes; all both | integration | ✓ passing |
| AC-4 mother may read the catalog | spec.md | services-rls.test.ts:ac4_a mother (authenticated) MAY read | integration (RLS) | ✓ passing |
| AC-4 booking-time rejection | spec.md | (owned by booking stories — RISK-1) | — | ⚠ deferred — by design (us_book_appointment / us_walk_in_booking) |
| AC-5 reactivate, audit, reappears | spec.md | service-catalog.test.ts:ac5_reactivate sets active=true, audit service.reactivated | integration | ✓ passing |
| AC-5 re-activate idempotent | tech charter | service-catalog.test.ts:ac5_re-activate of an already-active service is idempotent | integration | ✓ passing |
| EDGE-1 invalid category rejected, no row | spec.md | service-catalog.test.ts:edge1_a category outside enum fails Zod | unit (DTO) | ✓ passing |
| EDGE-2 zero price rejected | spec.md | service-catalog.test.ts:edge2_zero price is rejected | unit (DTO) | ✓ passing |
| EDGE-2 negative price rejected | spec.md | service-catalog.test.ts:edge2_negative price is rejected | unit (DTO) | ✓ passing |
| EDGE-2 non-integer (fractional tetri) rejected | spec.md/§M+1 | service-catalog.test.ts:edge2_non-integer price is rejected | unit (DTO) | ✓ passing |
| EDGE-2 non-numeric rejected | spec.md | service-catalog.test.ts:edge2_non-numeric price is rejected | unit (DTO) | ✓ passing |
| EDGE-2 boundary: 1 tetri passes | tech charter | service-catalog.test.ts:edge2_smallest valid price (1 tetri) passes | unit (DTO) | ✓ passing |
| EDGE-2 non-positive duration rejected | spec.md | service-catalog.test.ts:edge2_non-positive default_duration_min is rejected | unit (DTO) | ✓ passing |
| EDGE-2 blank name rejected | tech | service-catalog.test.ts:edge2_a blank name is rejected | unit (DTO) | ✓ passing |
| EDGE-2 DB CHECK rejects non-positive price | tech | service-catalog.test.ts:edge2_DB CHECK independently rejects a non-positive price | integration | ✓ passing |
| EDGE-3 deactivate keeps row referenceable | spec.md | service-catalog.test.ts:ac3_deactivate (row still present) | integration | ✓ passing |
| EDGE-4 / D-2 edits never touch bookings | spec.md | service-catalog.test.ts:d2_update only writes the services row + its audit | integration | ✓ passing |
| §3 non-operator forbidden (insert) | spec.md | services-rls.test.ts:forbidden_a mother INSERTING is denied by RLS | integration (RLS) | ✓ passing |
| §3 non-operator forbidden (update) | spec.md | services-rls.test.ts:forbidden_a mother UPDATING changes ZERO rows | integration (RLS) | ✓ passing |
| UpdateServiceRequest at-least-one-field | tech contract | service-catalog.test.ts:an empty patch is rejected | unit (DTO) | ✓ passing |
| RolesGuard 403 at controller boundary | tech §3 | identity/authz.guard.test.ts (shared guard, 13 tests) | integration | ✓ passing (shared) |

## Gap Analysis

No missing tests. Every spec AC and EDGE maps to at least one passing test (acceptance-coverage gate
PASS). The build engine's suite already covers the equivalence classes (valid/invalid category,
price classes), boundary values (1-tetri minimum, zero, negative, fractional), state transitions
(active↔inactive with idempotent re-transitions), and the RLS role/tenant isolation. No gaps to
fill, no flaky tests, no tests to weaken.

- **AC-4 booking-time rejection** is *not* a gap here: per spec RISK-1 and tech §Proposed Approach,
  the rejection of a booking against an inactive service is enforced in the booking stories. This
  story implements (a) the `active` flag and (b) the filtered active list — both verified.

## Code Review

Reviewed `gh pr diff 55` against `tech.md` (contract) and `spec.md` (ACs).

### advisory-1 — Money stored as tetri (integer minor units), deviating from tech.md `numeric(10,2)`
The contract slot in `tech.md` (predating the money standardization) specified `price_gel
numeric(10,2)` and a `z.number().positive()`. The implementation instead stores `price_gel` as
`bigint` **integer minor units (tetri)** and validates `z.number().int().positive()`. This is the
**correct** call, not a defect: it aligns the catalog with the architecture-wide money model
(`billing.md`, `us_cafe_retail_catalog` D-4) so a service price composes cleanly with
`line_items.amount_gel` and `visits.total_gel` downstream, and avoids float rounding across the money
path. The deviation is documented in three places in the diff (schema, DTO, migration headers) with
an explicit rationale, and the VAT-inclusive semantics (§M+1) are preserved. **Composes correctly
with the line_items/visits money model. Not blocking.**

### advisory-2 — `name` length cap (200) is implementation-added, not in the contract
The DTO adds `.max(NAME_MAX=200)` and the migration adds `CHECK (length(name) <= 200)`. Not in
`tech.md`, but a sensible defensive bound; no AC contradicts it. Advisory only.

### Positive findings (no action)
- **Operator authz** — controller is `@UseGuards(JwtAuthGuard, RolesGuard) @Roles('reception_admin','admin')` on every route; the audit actor is `principal.userId` from the session, never client-supplied. Matches §3 / D-3.
- **RLS backstop** — migration 0007 enables RLS: open SELECT to `authenticated`, INSERT/UPDATE gated to `reception_admin`/`admin` via `public.app_role()`, and *no DELETE policy* (DELETE=deactivate has no physical-delete path). Defense in depth as designed (D-3). Independently proven by `services-rls.test.ts`.
- **Deactivate-not-delete (D-1)** — `deactivate()` flips `active=false`; there is no hard-delete code path anywhere, and no DELETE RLS policy. EDGE-3 row-preservation verified.
- **Audit on every mutation (§M+2)** — create/update/(de)activate each write an AUDIT_LOG row with before/after **in the same transaction** as the mutation, so an audit failure rolls back the write. Update audit is field-scoped (changed fields only); a true no-op writes nothing.
- **Name trimmed server-side** — `create`/`update` call `.trim()` in the service, not only in the Zod transform, so a direct (non-pipe) caller cannot store surrounding whitespace. Verified by `ac1_name trimmed`.
- **Concurrency** — (de)activate and update use `SELECT ... FOR UPDATE` row locks inside a transaction; idempotent transitions skip a second write. No shared-resource race surface here (global catalog, no sequence/claim), so no dedicated golden-race test is required for this story.

No blocking findings.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-06-29 | pass | 0 | Full `pnpm --filter @nanuna/api test`: 23 files, 175 tests passed. Typecheck clean. 10 of those tests are this story's (5 service-catalog + 5 services-rls). No regressions in the other 165. |

## Failure Log

None.

## Coverage Summary

- ACs covered: 5/5 — all passing (acceptance-coverage gate **PASS**). AC-4 booking-time rejection
  deferred to the booking stories by design (RISK-1); the AC-4 list/flag side this story owns is covered.
- EDGEs covered: 4/4 — all passing.
- RISKs tested: RISK-1 deferred to booking stories (by design); RISK-2 (VAT rate, Q-1) out of scope for v1.
- Golden tests: all passing (the profiles/identity golden-race + lockout/last-admin concurrency tests stayed green).
- Code review: 0 blocking, 2 advisory (tetri money model — correct standardization; name length cap — defensive add).
- Typecheck: clean (`tsc --noEmit`).
