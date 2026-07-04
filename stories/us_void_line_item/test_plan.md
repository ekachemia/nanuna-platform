---
story_id: us_void_line_item
status: needs-test
author: verify-engine
created: 2026-07-03
last_run: 2026-07-03
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Void a line item pre-settlement [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 void excludes item from total | spec.md / charter | test/billing/void-line-item.test.ts:ac1_void sets voided_at/voided_by/void_reason, recomputes total excluding it, row stays | integration | ✓ exists |
| AC-1 total→0 integer tetri | spec.md | test/billing/void-line-item.test.ts:ac1_voiding every item drives the total to zero (integer tetri) | integration | ✓ exists |
| AC-2 reason required (empty/ws/missing/1-char) | spec.md | test/billing/void-line-item.test.ts:ac2_* (contract parse) + ac2_valid reason captured in audit | contract + integration | ✓ exists |
| AC-3 void after settle blocked (settled) | spec.md | test/billing/void-line-item.test.ts:ac3_void on a settled visit ⇒ visit_settled, item unchanged, no audit | integration | ✓ exists |
| AC-3 void after settle blocked (payment_pending) | spec.md | test/billing/void-line-item.test.ts:ac3_void on a payment_pending visit ⇒ visit_settled | integration | ✓ exists |
| AC-4 audited before/after | spec.md | test/billing/void-line-item.test.ts:ac4_a real void writes ONE line_item.voided audit, actor=operator, before=live/after=voided | integration | ✓ exists |
| AC-5 idempotent re-void no-op | spec.md | test/billing/void-line-item.test.ts:ac5_re-voiding an already-voided item is an idempotent no-op preserving original metadata | integration | ✓ exists |
| AC-5 operator-only (403 mother/nanuna) | spec.md / §3 | test/billing/void-line-item-authz.test.ts:ac5_void admits ONLY reception_admin/admin | structural (guard wiring) | ✓ added |
| EDGE-1 void races visit close | spec.md | covered by ac3_* (in-txn FOR UPDATE + status='open' gate) + race test | integration | ✓ exists |
| EDGE-2 void service/childcare item | spec.md | test/billing/void-line-item.test.ts:edge2_void a service line item ⇒ charge excluded; no cross-service write | integration | ✓ exists |
| EDGE-3 empty/whitespace reason | spec.md | test/billing/void-line-item.test.ts:ac2_whitespace-only reason rejected + ac2_empty rejected | contract | ✓ exists |
| EDGE-4 concurrent double-void golden race | spec.md / charter | test/billing/void-line-item-race.test.ts:race_N concurrent voids ⇒ exactly one void, one audit, no 500 | concurrency (real parallel txns) | ✓ exists |
| (extra) unknown line item id | designing-test-cases | test/billing/void-line-item.test.ts:ac5_unknown line item id ⇒ line_item_not_found | integration | ✓ exists |
| RISK-1 audit completeness | tech.md | covered by AC-4 audit assertions (before/after + reason + actor) | integration | ✓ (via AC-4) |
| DB CHECK line_items_void_reason_ck | migration 0019 | data-layer backstop (voided row must carry reason) | migration | ✓ present (0019) |

## Gap Analysis

- **AC-5 operator-only (403) — GAP FILLED.** The service-level tests exercise `LineItemsService`
  directly and never traverse the controller's role guard, so AC-5's "only an authorized operator may
  void; a mother/nanuna is forbidden" clause was uncovered. Added
  `test/billing/void-line-item-authz.test.ts` — a structural check of the guard wiring
  (`JwtAuthGuard` + `RolesGuard` on the class; `@Roles('reception_admin','admin')` on the void
  handler; `mother`/`nanuna` excluded), the same proven pattern `close-visit-authz.test.ts` uses. The
  RolesGuard enforcement mechanism itself is proven in `identity/authz.guard.test.ts`.
- All other ACs and EDGEs mapped to pre-existing passing tests. No behavioural gaps found.

## Code Review

| Finding | Severity | Note |
|---|---|---|
| Contract conformance (DTO ↔ tech.md Typed Contract Slot) | advisory (pass) | `VoidLineItemRequest`/`VoidLineItemResponse`/`LineItemDto`/`BillingLineItemVoidedEvent` match the tech.md contract exactly; DTO adds a sensible `.max(300)` reason bound. |
| Pre-settlement gate + concurrency (EDGE-1/EDGE-4) | advisory (pass) | `FOR UPDATE` on the parent visit + `status='open'` assertion runs inside the txn BEFORE the already-voided short-circuit, closing the close-race; idempotent `UPDATE ... WHERE voided_at IS NULL RETURNING *` gives exactly-one-void. Matches tech.md decision. |
| Total recompute (beyond tech.md) | advisory (pass) | Implementation recomputes `visits.total_gel` from non-voided rows at void time (in-txn), not just relying on `us_close_visit`. Stronger than the contract required; the running tab total is correct immediately. |
| Audit (AC-4, §M+2) | advisory (pass) | one `line_item.voided` with before=live-charge / after=voided+reason, actor=session operator, written in-txn; none on the no-op or on reject. |
| Event emission (AC-5/EDGE-4) | advisory (pass) | `billing.line_item.voided` emitted post-commit, only on a real void, never on the no-op. Publisher never throws. |
| Authz (AC-5, §3) | advisory (pass) | operator-only guard; `voided_by` from `principal.userId`, never client input; `ParseUUIDPipe` on the id; Zod reason gate before any DB work. |

No blocking findings.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass (void files) | 0 | 16/16 void tests green (13 behaviour + 1 golden race + 2 authz). |
| 2 | 2026-07-03 | pass (full suite) | 0 | `pnpm --filter @nanuna/api test` (DB_POOL_MAX=6, serialized): **61 files / 476 tests passed**, 0 failures, exit 0, 868s. Typecheck clean after additive merge resolution. Benign Postgres "already exists, skipping" notices from childcare `ensure-*-table` helpers (idempotent DDL) — not failures. |

## Coverage Summary

- ACs covered: 5/5 (all passing) — coverage gate PASS
- EDGEs covered: 4/4 (all passing)
- RISKs tested: 1/1 (RISK-1 via AC-4; RISK-2 is a design note, not testable)
- Golden tests: concurrent double-void race passing
- Code review: 0 blocking, 6 advisory (all pass)

---

## Verify — [fe]

**Layer:** fe · **PR:** #97 (`feat/fe_us_void_line_item_v2`) · **Date:** 2026-07-04 ·
**Result:** GREEN · **Loop counter:** 0

Verified in a fresh detached worktree off `origin/feat/fe_us_void_line_item_v2`. The branch already
contained `origin/main`, so `git merge origin/main` was a clean no-op — **no additive conflict** in
`messages.ts` / `visit-tab.tsx` / `line-items.ts` / `globals.css` this round. Typecheck re-run clean.

### FE Coverage Matrix (every AC + EDGE → a passing test — hard gate PASS)

| ID | Test name | Type | Status |
|---|---|---|---|
| AC-1 void → voided row, total recomputed, stays visible | e2e:ac1_void_row_marks_voided_with_reason_and_decrements_total · unit:voidLineItem/ac1_void_maps_200_voided_true · panel:ac1_submitting_a_real_void_calls_onVoided_and_closes | e2e+unit | ✓ |
| AC-2 reason required | e2e:ac2_confirm_disabled_until_reason_and_whitespace_only_rejected · unit:ac1_trims_the_reason · panel:ac2_edge3_confirm_disabled | e2e+unit | ✓ |
| AC-3 settled → no void / refund path | e2e:ac3_settled_visit_offers_no_void_and_links_to_refund · unit:ac3_void_on_settled_visit_maps_to_visit_settled | e2e+unit | ✓ |
| AC-4 audit before/after | backend-only (not FE-observable) — covered in be lane (PR #82, AC-4 above) | — | ⚠ deferred to be |
| AC-5 operator-only; re-void no-op | e2e:ac5_already_voided_row_has_no_void_action · e2e:ac5_non_operator_403_redirects_never_paints · unit:ac5_revoid_maps_200_voided_false | e2e+unit | ✓ |
| EDGE-1 void races visit close | e2e:edge1_void_race_settled_shows_use_refund_notice_row_unchanged · panel:edge1_visit_settled_409_surfaces_refund_notice | e2e+unit | ✓ |
| EDGE-2 void a service/childcare-typed item | e2e:edge2_void_a_service_type_line_item_works_the_same_from_the_tab | e2e | ✓ (added) |
| EDGE-3 empty/whitespace reason rejected | e2e:ac2_...whitespace_only_rejected · panel:ac2_edge3_confirm_disabled | e2e+unit | ✓ |
| EDGE-4 double-void idempotent | unit:ac5_revoid_maps_200_voided_false · e2e:ac5_already_voided_row_has_no_void_action | unit+e2e | ✓ |
| i18n runtime (useT, ka+en parity) | unit:i18n.test (key parity + no-empty) · unit:i18n_no_hardcoded_locale · panel:i18n_renders_georgian_copy / i18n_renders_english_copy | unit | ✓ |
| a11y (role, focus, accessible name, aria-live) | e2e:a11y_dialog_opens_focused_on_reason_and_disabled_confirm_is_described · e2e:ac1_a11y_announces_the_void_and_recomputed_total_via_aria_live · panel:a11y_dialog_is_modal_reason_is_required | e2e+unit | ✓ (added) |

### Gaps filled (tests only — no product code touched)

- **EDGE-2** — added `edge2_void_a_service_type_line_item_works_the_same_from_the_tab`: proves the
  Void action + reason dialog + voided display + total exclusion work identically for a `service`-typed
  row (FE treats every type uniformly; no cross-service write reachable here).
- **a11y** — added `a11y_dialog_opens_focused_on_reason_and_disabled_confirm_is_described` +
  `ac1_a11y_announces_the_void_and_recomputed_total_via_aria_live` +
  `void_line_item_panel.test.tsx:a11y_dialog_is_modal_reason_is_required`.
- **i18n runtime render** — added `apps/web/tests/unit/void_line_item_panel.test.tsx` rendering the
  panel under `LocaleProvider` for both `ka` and `en` (deterministic jsdom component test instead of a
  fragile e2e locale-switch, since the e2e suite is single-locale seeded).

### Test-bug fix during the run (no product change)

- An `#:r2:` CSS selector for a `useId()`-generated id was invalid CSS → switched to an
  `[id="..."]` attribute selector.

### Code Review (FE diff)

- **advisory** — `visit-tab.tsx onVoided`: `setAnnounce` reads `totalGel` from the render closure
  while `setTotalGel` uses the functional updater; two voids in the same tick could announce a stale
  total. Benign (dialog closes between voids → sequential); e2e confirms the correct recomputed total.
- **conformance (pass)** — `voidLineItem` mirrors the typed contract exactly (POST
  `/v1/billing/line-items/:id/void`, body `{reason}` only, actor server-derived §3, reason trimmed to
  mirror backend Zod, 200→`voided` bool preserves idempotent no-op, 409 visit_settled typed, 403 via
  authzFetch redirect).
- **security (pass)** — no secrets, no client-supplied actor; authzFetch→/403 gate; reason renders as
  auto-escaped React children (no XSS). **0 blocking findings.**

### Run Results (fe)

| Suite | Result | Notes |
|---|---|---|
| unit (`pnpm --filter @nanuna/web test`) | 366/366 pass | incl. 7 void client + 6 new panel component tests + i18n guards |
| e2e void (`playwright test void_line_item`) | 9/9 pass | incl. added EDGE-2 + a11y + aria-live |
| full e2e (`playwright test`) | 216 pass | 2 pre-existing `verify.spec.ts` Supabase-env failures ignored per charter |
| typecheck (`pnpm --filter @nanuna/web run typecheck`) | clean | i18n runtime-pattern guard passes |

### Coverage Summary (fe)

- ACs covered: 5/5 (AC-4 audit is backend-only, verified in be lane) — coverage gate PASS
- EDGEs covered: 4/4
- i18n: parity + runtime-pattern + component render — pass
- a11y: role/focus/accessible-name/aria-live — pass
- Code review: 0 blocking, 1 advisory

### Routing

Story is `sensitivity: true` (security-required). On GREEN the FE PR #97 merge is **DEFERRED to the
Security agent**: PR #97 marked ready, gate_merge confirmed green, `advance(test→security)` emitted.
The Security agent owns the PR #97 merge + final `advance(security→done)`. Run `/sdlc-security
us_void_line_item` next.
