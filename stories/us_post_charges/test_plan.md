---
story_id: us_post_charges
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Post charges to the tab [layer=be]

The single attach point where all four `LINE_ITEMS.type` values land on the one open `VISIT`
(§1, §9): reception-posted café/retail + event-driven `service`/`childcare`. Verified against the
live dev DB (migration 0014 applied). Merge of `origin/main` into the verify branch was clean and
purely additive (schema barrel + `billing.module.ts` unioned line-items alongside catalog/visits;
no conflicts).

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 reception posts café/retail (snapshot amount, audit, total) | spec.md | line-items.test.ts:ac1_posts an active cafe item qty 1 | integration | ✓ passing |
| AC-1 qty>1 one row, amount=price*qty (D-5) | spec.md | line-items.test.ts:ac1_posts a retail item qty 3 | integration | ✓ passing |
| AC-1 accumulation into total | spec.md | line-items.test.ts:ac1_two different posts accumulate | integration | ✓ passing |
| AC-1/D-3/RISK-1 non-retroactive price snapshot | spec.md/tech.md | line-items.test.ts:ac1_editing the catalog price AFTER a post leaves amount unchanged | integration | ✓ passing |
| AC-1/D-3 new post after edit uses new price; old row untouched | tech.md | line-items.test.ts:ac1_a NEW post after a price edit uses the NEW price | integration | ✓ passing |
| AC-2 service line item from scheduling.booking.done | spec.md | line-items.test.ts:ac2_booking.done ⇒ one service row, audited | integration | ✓ passing |
| AC-3 childcare line item from childcare.custody.released | spec.md | line-items.test.ts:ac3_custody.released ⇒ one childcare row | integration | ✓ passing |
| AC-4 operator-only guard wiring (POST reception_admin/admin) | spec.md | line-items-authz.test.ts:ac4_POST admits ONLY reception_admin/admin | unit (metadata) | ✓ passing |
| AC-4 GET tab read admits operators + mother, never nanuna | spec.md | line-items-authz.test.ts:ac4_GET admits operators + mother | unit (metadata) | ✓ passing |
| AC-4 open-visit-only (reception post) | spec.md | line-items.test.ts:edge3_reception post to a settled/payment_pending visit | integration | ✓ passing |
| EDGE-1 event with no open visit surfaced (no_open_visit) | spec.md | line-items.test.ts:edge1_booking.done/custody.released for absent visit | integration | ✓ passing |
| EDGE-2 duplicate event ⇒ exactly one row, no 2nd audit | spec.md | line-items.test.ts:edge2_duplicate booking.done/custody.released | integration | ✓ passing |
| EDGE-2 café/retail repeats allowed (two coffees) | spec.md | line-items.test.ts:edge2_reception posts the SAME cafe item twice | integration | ✓ passing |
| EDGE-2 dedupe is per-visit (same source_ref diff visits) | spec.md | line-items.test.ts:edge2_same source_ref on DIFFERENT visits | integration | ✓ passing |
| EDGE-3 event to a settled visit not attached | spec.md | line-items.test.ts:edge3_booking.done to a settled visit | integration | ✓ passing |
| EDGE-4 deactivated / unknown catalog item ⇒ item_unavailable | spec.md | line-items.test.ts:edge4_deactivated/unknown item | integration | ✓ passing |
| §M+3.4 event de-dupe GOLDEN RACE (N parallel booking.done) | tech.md/business_logic.md | line-items-dedupe-race.test.ts:race_N concurrent booking.done | concurrency (real parallel txns) | ✓ passing |
| §M+3.4 concurrent custody.released ⇒ one row | tech.md | line-items-dedupe-race.test.ts:race_concurrent custody.released | concurrency | ✓ passing |
| Tenant scoping / IDOR — mother reads only her own tab | tech.md threat model | line-items-rls.test.ts:rls_motherA un-scoped SELECT / by-id fetch of motherB | integration (RLS) | ✓ passing |
| Operator reads across mothers | tech.md | line-items-rls.test.ts:rls_operator MAY read across mothers | integration (RLS) | ✓ passing |
| Mother has no write policy (data-layer defence) | tech.md threat model | line-items-rls.test.ts:rls_a mother has NO insert / cannot UPDATE | integration (RLS) | ✓ passing |
| Typed contract (PostChargeRequest) validation | tech.md | line-items.test.ts:dto_post-charge request contract | unit | ✓ passing |
| NFR-2 exactly-once under duplicate/concurrent delivery | tech.md | covered by dedupe-race + edge2 tests | concurrency | ✓ passing |

## Gap Analysis

No coverage gaps. Every `AC-N` and `EDGE-N` from `spec.md`, plus every Test Charter line
(happy / boundary / failure / integration) from `tech.md`, maps to at least one passing test.
The build engine's suite was already comprehensive; the verify pass added no new tests — the
mandatory sub-skills (designing-test-cases, writing-concurrency-tests, eliminating-flaky-tests)
were applied to audit the existing matrix and found it complete:

- Boundaries covered: qty=0/-1/1.5 rejected (DTO), qty≥1 accepted, snapshot vs live-price boundary.
- Illegal state transitions covered: post to settled / payment_pending / absent visit all rejected.
- Concurrency: real N-way parallel transactions on the dedupe index (not mocked).
- Tenant isolation: cross-mother IDOR read denied at the RLS layer.

### RISKs

- RISK-1 (non-retroactive pricing): **tested** — `ac1_editing the catalog price AFTER a post`.
- RISK-2 (dedupe scope vs café/retail repeats): **tested** — `edge2_reception posts the SAME cafe item twice`.

## Code Review (Phase 3b — diff review)

Reviewed the diff (`line-items.service.ts`, `line-items.controller.ts`, `dto/line-item.dto.ts`,
`schema/line-items.ts`, `0014_line_items.sql`) against `tech.md` (contract) and `spec.md` (ACs).

Findings:

- **Contract conformance** — matches the Typed Contract Slot exactly: `PostChargeRequest`
  (catalogItemId uuid + quantity positive int default 1), `LineItemDto`, and the consumed-event
  interfaces. `amountGel` is integer tetri throughout (bigint mode:'number'; `price_gel * quantity`);
  no floats anywhere in the money path. **advisory:** `LineItemDto.sourceRef` is `string | null`
  in the DTO whereas the tech.md contract sketch typed it `string`; the code's nullable is the
  more correct/safe rendering (source_ref is nullable in the schema) — not a drift, an improvement.
- **Snapshot invariant (D-3/RISK-1)** — `amountGel` captured at post from the catalog row inside the
  transaction; read paths never re-join live catalog price; `recomputeTotal` sums the snapshotted
  `amount_gel`. Correct and non-retroactive.
- **Exactly-once (EDGE-2/§M+3.4)** — `INSERT ... ON CONFLICT DO NOTHING` targeting
  `(visit_id, source_ref) WHERE type IN ('service','childcare')`; the partial-unique DB index is the
  authority, not app logic; audit + total-recompute only fire on a genuine create. Correct.
- **Open-visit boundary (AC-4/EDGE-1/EDGE-3)** — visit locked `FOR UPDATE` + `status='open'`
  asserted inside the txn for both the reception and event paths; absent visit ⇒ `no_open_visit`
  (surfaced, D-4), non-open ⇒ `visit_not_open`. Correct.
- **Authz / tenant scoping** — controller carries JwtAuthGuard + RolesGuard; POST is
  reception_admin/admin only; `created_by`/audit actor is `operator.userId` (session), never client
  input. RLS backstops the read boundary (mother own-tab only) and denies any client write. No IDOR.
- **Audit (§M+2)** — `line_item.posted` written in the same transaction as the insert (atomic:
  an audit failure rolls back the money write); system-posted charges use actor null; none on a
  de-dupe no-op.
- **Security smells** — none. No injection (parameterized Drizzle), no secrets, no unsafe
  deserialization, price never trusted from the body.

**Blocking findings: 0. Advisory findings: 1** (the nullable-sourceRef improvement noted above).

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass (for this story) | 0 in us_post_charges | Full API suite: 372/373 passed. The 1 failure is a pre-existing flaky concurrency test in an unrelated, already-merged story (see Failure Log). Typecheck clean. |

## Failure Log

### FAIL (out of scope — pre-existing flake): test/scheduling/book-appointment-race.test.ts
**Category**: flaky test (in another story's suite — NOT us_post_charges)
**Story**: us_book_appointment (merged to main in PR #63; on origin/main before this branch)
**Expected**: a losing concurrent booking's rejection reason is an HttpException with getStatus()===409
**Actual**: intermittently `undefined` — the loser's reason is sometimes a raw Postgres
serialization / connection error (under serialized-DB pool contention) rather than the mapped 409.
**Non-determinism proof**: the failing subtest moves between runs (`race_repeated_rounds` in the full
run → `room_race` in isolation → `provider_race` + `loser_leaves_no_trace` on a third run). The
single-winner invariant (`bookedCount === 1`) HOLDS every time — so this is NOT a real concurrency
defect; only the loser's error-mapping assertion is fragile under load.
**Scope**: my branch does not touch `services/api/src/modules/scheduling/` or
`services/api/test/scheduling/` (empty diff vs merge-base). Verify engine does not modify another
story's product code or tests. This flake is a test-fragility bug owned by us_book_appointment's
verify pass, to be fixed there (map/await the loser's DB error to the defined 409, or wait on the
observable rejection shape). It does not block us_post_charges.

## Coverage Summary

- ACs covered: 4/4 (all passing) — coverage gate: PASS
- EDGEs covered: 4/4 (all passing)
- RISKs tested: 2/2 (RISK-1, RISK-2)
- Golden race (§M+3.4 event de-dupe): passing (real parallel transactions)
- Tenant isolation / IDOR: passing (RLS backstop)
- Typecheck: clean
- Code review: 0 blocking, 1 advisory

---

## Verify — [fe]

**Layer:** fe | **PR:** #71 (`feat/fe_us_post_charges`) | **Branch verified:** `verify/us_post_charges_fe` off `origin/feat/fe_us_post_charges` | **Run date:** 2026-07-02 | **Result:** GREEN

Frontend of the single-attach-point tab: reception posts café/retail through the merged backend
`POST /v1/billing/visits/:id/line-items`; service/childcare rows arrive via the backend event seam
and simply render in the GET list (no operator UI — D-2). Prereq confirmed: backend PR #65 merged to
`main` (2026-07-02); `services/api/.../billing/line-items.*` present in `origin/main`.

**Worktree / merge:** fresh `git worktree add` off `origin/feat/fe_us_post_charges`. `git merge
origin/main` reported *Already up to date* — the fe branch was cut from current `main`, so origin/main
is an ancestor of HEAD. No conflict resolution needed; the anticipated additive conflicts in
`messages.ts` and `visit-tab.tsx` did not materialize (already unified on the branch). i18n block is
full ka+en parity (26 new keys × 2 locales); `--color-overlay` added to `globals.css` as a token;
`open_visit.spec.ts` carries the documented additive empty-line-items stub.

### Coverage Matrix — [fe]

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 post café/retail → row + total tick + confirm | spec.md | `line_items_client.test.ts:ac1_maps_201_to_posted_with_the_created_line_item` + `post_charges.spec.ts:ac1_post_cafe_charge_adds_row_ticks_total_and_confirms` | unit + e2e | ✓ pass |
| AC-1 quantity (price × qty, one row D-5) | spec.md | `line_items_client.test.ts:sends the operator-chosen quantity` + `post_charges.spec.ts:ac1_quantity_multiplies_line_amount_preview` | unit + e2e | ✓ pass |
| AC-2 service line item (booking.done) renders on tab | spec.md | `post_charges.spec.ts:event_driven_service_and_childcare_rows_render_with_no_operator_ui` (service row) | e2e | ✓ pass (FE receives/renders only; producing the event is backend, OOS-fe D-2) |
| AC-3 childcare line item (custody.released) renders on tab | spec.md | `post_charges.spec.ts:event_driven_...` (childcare row) | e2e | ✓ pass (FE receives/renders only) |
| AC-4 open-visit + authorized-actor only | spec.md | `post_charges.spec.ts:ac4_non_operator_403_on_line_items_redirects_and_never_paints` + `edge3_post_to_closed_visit...` + post-button gated on `isOpen` | e2e | ✓ pass |
| EDGE-1 no open visit (cold landing) | spec.md | `open_visit.spec.ts:verify_cold_deeplink_to_visit_tab_shows_prompt_not_error` (backend dead-letters per D-4) | e2e | ✓ pass |
| EDGE-2 same café item twice allowed → two rows | spec.md | `post_charges.spec.ts:edge2_same_cafe_item_twice_allowed_two_rows` | e2e | ✓ pass |
| EDGE-3 post to just-closed visit → notice, no row | spec.md | `line_items_client.test.ts:edge3_maps_409_visit_not_open...` + `post_charges.spec.ts:edge3_post_to_closed_visit...` | unit + e2e | ✓ pass |
| EDGE-4 deactivated/unpriced item → notice, no row | spec.md | `line_items_client.test.ts:edge4_maps_409/404_item_unavailable...` + `post_charges.spec.ts:edge4_deactivated_item...` + `picker_empty_when_no_active_items_links_to_catalog` | unit + e2e | ✓ pass |
| Money: tetri → ₾, no float drift | tech.md §M+1 | `line_items_client.test.ts:formatGel renders tetri as ₾ ... no float drift` (0.1 & 10.05 float traps) | unit | ✓ pass |
| Required UI states (loading / empty / error+retry / success) | ux.md | tab: `tab_line_items_error_offers_retry_then_recovers`; picker: `picker_empty...`, loading/error states rendered | e2e | ✓ pass |
| i18n: all strings via useT(), ka+en parity | CLAUDE.md fe rules | `i18n_no_hardcoded_locale.test.ts` (guard) + `i18n.test.ts` (parity) | unit | ✓ pass |

### Diff findings (Phase 3b code review)

- **Contract conformance:** `LineItemDto` + `PostChargeRequest` mirror the merged backend
  `line-item.dto.ts` verbatim; POST body carries only `{ catalogItemId, quantity }` — price never
  sent, snapshotted server-side (D-3). ✓
- **Money integrity:** `amountGel` stays integer tetri end-to-end; running total is integer addition
  (`(prev ?? 0) + lineItem.amountGel`); display only via the single `formatGel` seam — no manual
  `/100`/`toFixed` in the route components. No float drift. ✓
- **Recomputed total + aria-live:** `onPosted` ticks the total by the snapshotted line amount and
  fires a polite live-region announce; header renders the recomputed total. ✓
- **Operator-only / open-visit gate:** Post action gated on `isOpen`; all reads/writes route through
  `authzFetch` → 403 redirects to `/403` with no data painted (backend RolesGuard + RLS
  authoritative). ✓
- **a11y:** `role=dialog` + `aria-modal` + focus-entry + Esc/backdrop close; type/kind badges are
  text not colour-alone; labelled search + qty; ≥44px targets. ✓
- **Accepted deviations:** sessionStorage visit-header handoff (no GET-visit-by-id in contract);
  sibling `open_visit.spec` additive stubs; `--color-overlay` design token. ✓
- **Advisory (non-blocking):** focus enters the dialog on open but there is no explicit Tab-cycle
  wrap inside it (Esc + backdrop-click close are present). Required a11y states are all reachable and
  tested — advisory only.

### Gaps filled

None required — the build engine's tests already map every AC + EDGE to a passing assertion at both
the unit (contract-mapping / money seam) and e2e (behavior) layers. No product code modified.

### Run output

- **Typecheck** (`pnpm --filter @nanuna/web run typecheck`): clean.
- **Unit** (`pnpm --filter @nanuna/web test`): **239 passed / 239** across 20 files — incl.
  `line_items_client.test.ts` (11), `i18n_no_hardcoded_locale.test.ts` (2, i18n guard PASS),
  `i18n.test.ts` (6, parity PASS).
- **e2e** (local `playwright test post_charges.spec.ts open_visit.spec.ts`): **16 passed / 16**
  (9 post_charges + 7 open_visit).

### Coverage Summary — [fe]

- ACs covered: 4/4 (all passing) — coverage gate: **PASS**
- EDGEs covered: 4/4 (all passing)
- Money (tetri → ₾, no float drift): passing
- Required UI states (loading/empty/error+retry/success): passing
- i18n guard + ka/en parity: passing
- Typecheck: clean
- Code review: 0 blocking, 1 advisory

### Routing

Story is `sensitivity: true` (tech.md frontmatter) / security-required. Per verify-engine 6-GREEN-FE
sensitive path: **do NOT merge PR #71.** gate confirmed (typecheck+unit+e2e green; Vercel build
advisory). Emitted `advance(test→security)`. The Security agent owns the PR #71 merge and the final
`advance(security→done)`.
