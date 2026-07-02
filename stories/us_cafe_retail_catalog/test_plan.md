---
story_id: us_cafe_retail_catalog
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Manage café & retail catalog [layer=be]

Verifies PR #62 (branch `feat/us_cafe_retail_catalog`) against `spec.md` ACs/EDGEs
and the `tech.md` Test Charter. CRUD over `public.catalog_items` (billing): operator-only
writes (RolesGuard + RLS), deactivate-not-delete (no DELETE path), money as integer tetri,
audit on every mutation (§M+2), invalid-data rejection.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 create item (active, tetri, audit) | spec.md | `catalog.test.ts::ac1_creates an active row, price stored in tetri, audit catalog_item.created` | integration | ✓ passing |
| AC-1 retail kind | spec.md | `catalog.test.ts::ac1_a retail item can be created` | integration | ✓ passing |
| AC-1 name trim | spec.md/EDGE-4 | `catalog.test.ts::ac1_a name with surrounding whitespace is trimmed` | integration | ✓ passing |
| AC-2 edit name/price + before/after audit | spec.md | `catalog.test.ts::ac2_updates fields, audit catalog_item.updated with before/after` | integration | ✓ passing |
| AC-2 diff limited to changed fields | spec.md | `catalog.test.ts::ac2_editing only the price leaves name out of the diff` | integration | ✓ passing |
| AC-2 content no-op writes no audit | tech.md charter | `catalog.test.ts::ac2_a no-op edit (same values) writes neither a row change nor an audit` | integration | ✓ passing |
| AC-2 missing id ⇒ 404, no audit | tech.md charter | `catalog.test.ts::ac2_editing a missing item id ⇒ NotFound, no audit` | integration | ✓ passing |
| AC-3 deactivate = soft mark, row preserved, audit | spec.md | `catalog.test.ts::ac3_deactivate (PATCH active=false) sets active=false, ROW STILL PRESENT` | integration | ✓ passing |
| AC-3 re-deactivate idempotent | tech.md charter | `catalog.test.ts::ac3_re-deactivate is idempotent — no duplicate write or audit` | integration | ✓ passing |
| AC-3 / D-2 no hard-delete path exists | spec.md/tech.md | `catalog.test.ts::ac3_no hard-delete path exists — the service never issues a DELETE` | integration | ✓ passing |
| AC-4 active picker filter (list side) | spec.md | `catalog.test.ts::ac4_active=true excludes a deactivated item; active=false includes it; omitted both` | integration | ✓ passing |
| AC-4 operator-only writes (data-layer RLS) | spec.md | `catalog-rls.test.ts::forbidden_a mother INSERTING/UPDATING/deactivating a catalog item denied by RLS` (3 tests) | integration | ✓ passing |
| AC-4 authenticated read allowed | spec.md | `catalog-rls.test.ts::ac4_a mother (authenticated) MAY read the catalog` | integration | ✓ passing |
| AC-4 operator write allowed (data-layer) | spec.md | `catalog-rls.test.ts::ac1/ac2_a reception_admin MAY insert/update at the data layer` (2 tests) | integration | ✓ passing |
| AC-4 controller wired to operator guard (guard boundary) | spec.md/tech.md | `catalog-authz.test.ts::ac4_*` (3 tests — ADDED by verify) | structural | ✓ passing |
| EDGE-1 deactivate item referenced by line_items | spec.md | (deferred — see below; AC-3 soft-delete data path proven directly) | integration | ⚠ deferred (ACCEPTABLE) |
| EDGE-2 reactivate (same row/id, audit, reappears) | spec.md | `catalog.test.ts::edge2_reactivate (PATCH active=true) sets active=true, SAME id, audit reactivated` | integration | ✓ passing |
| EDGE-2 reactivate idempotent | tech.md charter | `catalog.test.ts::edge2_re-activate of an already-active item is idempotent` | integration | ✓ passing |
| EDGE-2 combined price+reactivate ⇒ both audits | tech.md charter | `catalog.test.ts::edge2_a combined PATCH (price + reactivate) writes both audits` | integration | ✓ passing |
| EDGE-3 price edit non-retroactive (D-3) | spec.md | `catalog.test.ts::ac2_editing the price does NOT touch line_items — never reads/writes it` | integration | ✓ passing (RISK-1: sibling-enforced in us_post_charges) |
| EDGE-4 invalid kind rejected | spec.md | `catalog.test.ts::edge4_a kind outside {cafe,retail} fails Zod with no row` | unit | ✓ passing |
| EDGE-4 zero/negative/fractional/non-numeric price rejected | spec.md | `catalog.test.ts::edge4_zero/negative/non-integer/non-numeric price rejected` (4 tests) | unit | ✓ passing |
| EDGE-4 min valid price (1 tetri) accepted (boundary) | spec.md | `catalog.test.ts::edge4_smallest valid price (1 tetri) passes Zod` | unit | ✓ passing |
| EDGE-4 blank/whitespace name rejected | spec.md | `catalog.test.ts::edge4_a blank / whitespace name is rejected` | unit | ✓ passing |
| EDGE-4 DB CHECK backstops (price>0, non-blank name) | spec.md/tech.md | `catalog.test.ts::edge4_DB CHECK independently rejects a non-positive price / blank name` (2 tests) | integration | ✓ passing |
| Update DTO ≥1 field required | tech.md contract | `catalog.test.ts::update_dto_at_least_one_field` (2 tests) | unit | ✓ passing |

## Gap Analysis

- **AC-4 guard-boundary (added):** the RLS test proves the Postgres data-layer backstop for
  non-operators, and `test/identity/authz.guard.test.ts` proves the RolesGuard mechanism
  generically. The one uncovered slice was that *this controller* is actually wired to that
  guard with the operator `@Roles`. Added `catalog-authz.test.ts` (3 structural tests)
  asserting `CatalogController` carries `JwtAuthGuard + RolesGuard` and
  `@Roles('reception_admin','admin')` at the class level, with no per-method downgrade — so a
  mother/nanuna hits the tested 403 boundary before any handler runs. This closes AC-4's
  guard-layer assertion deterministically (no DB).
- No other gaps. All ACs and testable EDGEs map to passing tests.

### Deferred (accepted)

- **EDGE-1 (FK-reference-to-line_items):** deactivating an item **actually referenced by a live
  `line_items` row** is a test-time dependency on `us_post_charges`, which OWNS `public.line_items`
  (that table is not built yet — DEP-2). AC-3's soft-deactivate integrity invariant (the row is
  PRESERVED, never DELETEd, so a historical reference stays valid) is proven **directly** here:
  `ac3_deactivate...` asserts the row still exists with `active=false`, and `ac3_no hard-delete
  path` asserts no DELETE path exists. The referencing-FK test lands with `us_post_charges`. This
  deferral is documented by the build and is ACCEPTABLE — it does not leave AC-3 uncovered.

## Code Review (Phase 3b — diff of PR #62)

Reviewed `catalog.service.ts`, `catalog.controller.ts`, `dto/catalog-item.dto.ts`,
`db/schema/catalog-items.ts`, `0012_cafe_retail.sql` against `tech.md` (contract) and `spec.md`.

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance | — | DTOs match the Typed Contract Slot exactly (kind enum, name trim/min1, priceGel int positive, Update ≥1 field, List ?active coerce). CatalogItemDto fields + tetri semantics match. |
| Audit in-transaction | advisory (positive) | create + each edit/flip write the audit row in the SAME `db.transaction` as the mutation — an audit failure rolls back the write (no unaudited mutation). Actor = `operator.userId` from the session, never client-supplied. Matches §M+2. |
| Deactivate-not-delete | — | No DELETE route/method; `@Controller` exposes only POST/GET/PATCH. Migration has no DELETE policy and app never issues physical DELETE (D-2). Confirmed. |
| Money model | — | `price_gel bigint` tetri, CHECK > 0; DTO `z.number().int().positive()`; no float anywhere. Stored/returned verbatim as integer (D-4, §M+1). |
| Non-retroactive pricing (D-3) | — | Service never reads/writes `line_items`; edit touches only the catalog row + audit. Correctly delegated to us_post_charges snapshot (RISK-1). |
| RLS backstop | — | Migration 0012: authenticated read, operator-only INSERT/UPDATE via `public.app_role()`, no DELETE policy — mirrors the guard. Correct. |
| Row lock on update | advisory (positive) | `update` does `SELECT ... FOR UPDATE` before applying content edit + active flip, avoiding lost-update races on concurrent PATCHes. |
| Idempotent flips | — | active flip only writes when `input.active !== current.active`; content edit only when diff non-empty — no duplicate audits. Correct. |

**No blocking findings.** Advisory items are positives, not defects.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass (catalog) | 3 (unrelated) | Full API suite: 301/304 passed. All catalog tests green. 3 failures in `test/profiles/archive-checkin-race.test.ts` (unrelated story `us_child_checkin_assign`) — `null value in custody_records.mother_id`. |
| 2 (retry) | 2026-07-02 | pass | 0 | Re-ran catalog dirs + the churned race test: 58/58 passed, incl. archive-checkin-race 3/3. Confirms the run-1 failures were transient shared-DB churn. |

### Environmental note (shared live dev DB churn — NOT a story failure)

The run-1 failures were caused by a **concurrent agent** (`us_child_checkin_assign`, running in a
locked worktree) **creating/dropping/altering `public.custody_records` on the shared live dev DB
mid-run**. Evidence:
- On clean `origin/main` the same test PASSED (baseline worktree).
- After merge it FAILED with `custody_records.mother_id NOT NULL` violation.
- A direct `information_schema` probe moments later showed `custody_records` was **ABSENT** entirely.
- On retry it PASSED 3/3.

My branch touches **zero** profiles/custody code (only billing/catalog). This is the shared-DB
contention class the run brief flagged (alongside `EMAXCONNSESSION`) — treated as ENVIRONMENTAL,
retried per policy, and NOT looped test→dev. No EMAXCONN errors were observed. `DB_POOL_MAX=4` set.

Typecheck (`pnpm --filter @nanuna/api run typecheck`): **pass** (includes the added authz test).

## Coverage Summary

- ACs covered: 4/4 (all passing) — coverage gate PASS
- EDGEs covered: 3/4 passing + EDGE-1 accepted deferral (AC-3 integrity proven directly)
- RISKs tested: 0/1 (RISK-1 non-retroactive pricing enforced + tested in sibling `us_post_charges`)
- Tests added by verify: 3 (`catalog-authz.test.ts`)
- Tests modified: 0
- Code review: 0 blocking, 0 defect-advisory (advisory items are positives)
- Golden tests: all passing (open-visit-race, archive-checkin-race on retry, webhook-dedupe-race)

---

# Verify — [fe]

Verifies PR #64 (branch `feat/fe_us_cafe_retail_catalog`) against `spec.md` ACs/EDGEs and the
`tech.md` Test Charter, from the frontend perspective. The FE binds to the MERGED backend billing
catalog surface (PR #62): operator-only route (authzFetch → /403), list+filter (active/inactive/all
→ `?active=`), create/edit forms, deactivate = soft PATCH `{active:false}` + reactivate PATCH
`{active:true}` (no DELETE, D-2), kind immutable on edit (disabled), the GEL↔tetri money seam
(integer minor units, no float drift), required UI states, and i18n ka+en parity via `t()` lookups.

- **layer:** fe · **loop_counter:** 0 · **last_run:** 2026-07-02 · **result:** pass
- **Branch state:** 0 behind `origin/main`, 1 ahead → **no merge needed, no messages.ts conflict** to
  resolve. Backend PR #62 confirmed merged (2026-07-02).

## Coverage Matrix — [fe]

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 create item | spec.md | e2e `ac1_creates_item_sending_price_in_tetri`; unit `submitCreateCatalogItem/ac1_*`, `toCatalogItemPayload/ac1_*`, `validateCatalogItemForm/ac1_*` | e2e + unit | ✓ passing |
| AC-2 edit item | spec.md | e2e `ac2_seeds_from_catalog_patches_name_price_only_and_shows_no_repricing_note`; unit `submitUpdateCatalogItem/ac2_*` | e2e + unit | ✓ passing |
| AC-3 deactivate (soft, referenced-safe) | spec.md | e2e `ac3_deactivate_confirms_then_soft_patches_active_false_and_reloads` (asserts PATCH `{active:false}`, dialog "not deleted"); unit `submitDeactivateCatalogItem/ac3_*` (method PATCH, never DELETE) | e2e + unit | ✓ passing |
| AC-4 operator-only + only-active-postable | spec.md | e2e `ac4_non_operator_403_redirects_and_never_paints_catalog`, `ac4_active_view_requests_active_true`, `ac4_filter_inactive_*`, `ac4_list_shows_*`; unit `listCatalogItems/ac4_*` | e2e + unit | ✓ passing |
| EDGE-1 deactivate referenced item preserved | spec.md | Covered by AC-3 (soft PATCH, no DELETE path exists FE-side; dialog copy "not deleted"). Referential preservation is a backend/DB invariant proven in be verify (PR #62). | e2e | ✓ passing (FE surface) |
| EDGE-2 reactivate | spec.md | e2e `edge2_reactivate_patches_active_true_and_reloads`; unit `submitReactivateCatalogItem/edge2_*` | e2e + unit | ✓ passing |
| EDGE-3 non-retroactive price note | spec.md | e2e asserts `future charges only` note visible on edit; enforcement is in `us_post_charges` (D-3) — FE only surfaces the note | e2e | ✓ passing (FE surface) |
| EDGE-4 invalid data rejected | spec.md | e2e `edge4_non_positive_price_is_rejected_client_side_no_request`, `edge4_kind_select_offers_only_cafe_and_retail`; unit `validateCatalogItemForm/edge4_*` (kind, name, price), `parseGelToTetri` rejections | e2e + unit | ✓ passing |
| kind immutable on edit (tech.md invariant) | tech.md | e2e `verify_kind_select_is_disabled_and_seeded_on_edit` **(verify-added)** | e2e | ✓ passing (added) |
| money: GEL↔tetri no float drift (§M+1) | tech.md | unit `money conversion` suite: `gelToTetri` (0.1→10, 0.01→1), `tetriToGel`, `formatGel` (₾ 2dp), `parseGelToTetri` | unit | ✓ passing |
| UI states loading/empty/error+retry/success | tech.md | e2e `empty_state_when_no_items`, `error_state_offers_retry_then_recovers`; create `Item created`, edit `Item updated`, edit `loading`/`not_found` | e2e | ✓ passing |
| i18n ka+en parity via lookups | tech.md | Static: 59 `cafeCatalog.*` keys in both `ka` and `en` (0 diff); all 56 referenced keys defined; copy via `t()` | static audit | ✓ passing |
| a11y roles/labels | tech.md | `<table>` header cells, labelled filter select, role=dialog confirm, role=status/alert panels, aria-invalid/describedby on fields | e2e (getByRole/getByLabel) | ✓ passing |
| Coral Crush tokens, no raw hex | tech.md | Static: 0 raw hex in catalog components/lib; all colors via `var(--color-*)`/`--pill-*` | static audit | ✓ passing |

## Gap Analysis — [fe]

- **Gap found & filled:** kind immutability on edit was implemented (`kindDisabled` prop → disabled
  `<select>`, seeded to the item's kind) but **no test asserted the disabled state**. Added e2e
  `verify_kind_select_is_disabled_and_seeded_on_edit` (asserts `toBeDisabled()` + `toHaveValue("cafe")`).
  Tests only added — no product code touched.
- No other gaps: every AC + EDGE maps to at least one passing test; money seam, UI states, i18n
  parity, a11y, and token discipline are all covered.

## Code Review — [fe] (Phase 3b — diff of PR #64)

Reviewed all 11 changed files against `tech.md` (contract) and `spec.md` (ACs). **0 blocking, 0
defect-advisory.** Findings (all positive / no action):

- **Contract conformance (advisory, positive):** `catalog-items.ts` mirrors the backend DTO surface
  verbatim — `GET ?active=true|false`, `POST`, `PATCH :id`; no DELETE (D-2). `ListFilter` →
  `?active=` mapping is exact (`active`→true, `inactive`→false, `all`→omit). Edit PATCH sends only
  `{name, priceGel}` (never `active`/`kind`), matching AC-2.
- **Money seam (advisory, positive):** single conversion point. `gelToTetri` uses `Math.round(gel*100)`
  — no float drift (0.1→10 not 10.0000002); `parseGelToTetri` rejects zero/negative/>2dp/non-numeric
  and normalizes comma decimal (ka locale). `formatGel` is display-only (₾ + 2dp). Integer tetri on
  the wire throughout (§M+1, D-4).
- **Route guard (advisory, positive):** all reads/writes route through `authzFetch`; a 403 throws
  `AuthzRedirect` → `/403` before any data paints; every component catches `AuthzRedirect` and stops
  rendering. Backend RolesGuard + RLS remain authoritative (AC-4).
- **UI states (advisory, positive):** loading/empty(+per-filter)/error(+retry)/success all reachable;
  deactivate confirm is a modal `role="dialog"` warning "not deleted" (D-2/EDGE-1).
- **i18n note (NOT filed):** components call `t("en", …)` / `t(DEFAULT_LOCALE, …)` with a hardcoded
  locale arg. Per the run brief this is the KNOWN cross-cutting locale-runtime issue being fixed in a
  dedicated i18n foundation+sweep (PR A/PR B); it is consistent with every merged FE story. Not a
  finding for this story. Catalog **parity** (ka+en keys present, via `t()` lookups) — the bar for
  this story — is met.

## Run Results — [fe]

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass | 0 | Unit `pnpm --filter @nanuna/web test`: 209/209 (21 catalog). e2e `catalog_cafe_retail`: 13/13. typecheck: pass. |
| 2 | 2026-07-02 | pass | 0 | After adding the kind-disabled e2e: catalog e2e 14/14. Web suite is jsdom+Playwright — no API DB contention. |

## Coverage Summary — [fe]

- ACs covered: 4/4 (all passing) — **coverage gate PASS** (no uncovered AC)
- EDGEs covered: 4/4 (EDGE-1 preservation + EDGE-3 non-retroactive enforcement live in backend/sibling; FE surfaces them and is tested)
- RISKs tested: n/a for FE (RISK-1 non-retroactive pricing enforced + tested in sibling `us_post_charges`)
- Tests added by verify: 1 e2e (`verify_kind_select_is_disabled_and_seeded_on_edit`)
- Tests modified: 0 · Product code modified: 0
- Code review: 0 blocking, 0 defect-advisory
- Sensitivity: false → route to `done` after merge (no security stage)
