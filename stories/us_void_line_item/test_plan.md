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
