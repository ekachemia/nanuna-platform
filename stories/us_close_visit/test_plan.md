---
story_id: us_close_visit
status: needs-test
author: verify-engine
created: 2026-07-03
last_run: 2026-07-03
result: pass
layer: fe
loop_counter: 0
---

# Test Plan — Close visit & finalize the tab [layer=fe]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 finalize VAT-inclusive total, closed outcome | spec.md | unit `close_visit_client.test.ts:ac1_close_finalizes_total_and_maps_200_closed_true` + e2e `close_visit.spec.ts:ac1_close_confirms_total_then_shows_closed_outcome` | unit + e2e | ✓ passing |
| AC-2 mark-paid → settled (operator, any visit) | spec.md / tech.md D-6 | unit `close_visit_client.test.ts:ac2_mark_paid_records_desk_settlement_maps_200_settled_true` + e2e `close_visit.spec.ts:ac2_mark_paid_closed_visit_shows_settled_outcome` | unit + e2e | ✓ passing |
| AC-2 mark-paid → settled (mother, OWN visit) | tech.md D-6 | e2e `mother_mark_paid.spec.ts:ac2_mother_marks_own_closed_visit_paid_shows_settled` | e2e | ✓ passing |
| AC-3 close blocked while child in care (§10 gate) — NAMES children | spec.md | unit `close_visit_client.test.ts:ac3_children_in_care_409_maps_to_blocker_naming_children` + e2e `close_visit.spec.ts:ac3_children_in_care_blocks_close_naming_them_visit_stays_open` | unit + e2e | ✓ passing |
| AC-3 hard block — no "close anyway", visit stays open | spec.md / UX-D2 | e2e `close_visit.spec.ts:ac3_...` (asserts no close-anyway, Open pill, Close still offered) | e2e | ✓ passing |
| AC-4 zero-total visit closes to ₾0.00 | spec.md | unit `close_visit_client.test.ts:ac4_close_zero_total_visit_maps_closed_true_total_zero` + e2e `close_visit.spec.ts:ac4_zero_total_visit_closes_to_gel_zero` | unit + e2e | ✓ passing |
| AC-5 operator-only close (non-operator 403 → /403, no tab painted) | spec.md | e2e `close_visit.spec.ts:ac5_non_operator_403_on_close_redirects_and_never_settles` | e2e | ✓ passing |
| AC-5 idempotent re-close (closed:false neutral no-op) | spec.md | unit `close_visit_client.test.ts:ac5_reclose_on_non_open_visit_is_idempotent_noop_closed_false` | unit | ✓ passing |
| AC-5 idempotent re-mark (settled:false neutral no-op) | spec.md | unit `close_visit_client.test.ts:ac5_remark_on_settled_visit_is_idempotent_noop_settled_false` + e2e `close_visit.spec.ts:ac5_remark_settled_visit_is_idempotent_noop` | unit + e2e | ✓ passing |
| EDGE-1 §10 safety gate (== AC-3, the critical negative path) | spec.md | covered by AC-3 tests (unit + e2e) | unit + e2e | ✓ passing |
| EDGE-5 re-close already-closed/settled = no-op | spec.md | == AC-5 re-close (unit) + e2e Close not offered on non-open visit | unit + e2e | ✓ passing |
| EDGE-6 re-mark settled = no-op, no error | spec.md | == AC-5 re-mark (unit + e2e) | unit + e2e | ✓ passing |
| EDGE-7 mark-paid on open visit → visit_not_closed | tech.md | unit `close_visit_client.test.ts:edge7_mark_paid_on_open_visit_maps_to_visit_not_closed` + e2e `mother_mark_paid.spec.ts:edge7_mark_paid_visit_not_closed_shows_notice` | unit + e2e | ✓ passing |
| Money format — tetri → ₾ (no float drift) | tech.md §M+1 | unit `visits_client.test.ts` (formatGel/tetriToGel seam) + e2e ₾45.00/₾32.00/₾0.00 assertions | unit + e2e | ✓ passing |
| i18n runtime — ka+en key parity, no empty strings | Stack (i18n) | unit `i18n.test.ts:has identical keys in every locale` + `has no empty strings` | unit (guard) | ✓ passing |
| i18n runtime — no hardcoded locale literals | Stack (i18n) | unit `i18n_no_hardcoded_locale.test.ts` | unit (guard) | ✓ passing |
| a11y — dialog role/aria-modal/labelledby, safe-default focus, Esc | ux WCAG AA | e2e `close_visit.spec.ts:confirmation_esc_cancels_and_focus_opens_on_safe_default` | e2e | ✓ passing |
| a11y — named in-care children read by AT (list + link role) | ux AC-3 | e2e `close_visit.spec.ts:ac3_...` (role=heading/link/button, named li) | e2e | ✓ passing |
| UI states — my-tab loading/empty/error/retry | ux | e2e `my_tab.spec.ts` (pre-existing, merged base) | e2e | ✓ passing (base) |
| UI states — console tab cold/landed/loading/error/populated | ux | e2e `open_visit.spec.ts` (pre-existing, merged base) | e2e | ✓ passing (base) |
| Mother offered NO close action (operator-only) | tech.md D-6 | e2e `mother_mark_paid.spec.ts:open_visit_offers_no_mark_paid_action` (also asserts no Close) | e2e | ✓ passing |
| Transport-fault (500) → neutral error | tech.md | unit `close_visit_client.test.ts` (close + mark-paid `maps a transport fault to error`) | unit | ✓ passing |

## Gap Analysis

No gaps. Every fe-relevant `AC-N` and `EDGE-N` maps to at least one passing test at the unit
(contract-mapping) and/or e2e (behavior) level. The build engine authored a complete matrix; the
verify pass added no tests (all classes — every legal + illegal state transition on close and
mark-paid, both authz callers, money format, i18n parity, and a11y — were already covered).

State-transition classes verified (designing-test-cases):
- Close: `open → closed` (real), non-open → no-op (closed:false), 409 children_in_care, 403 → /403, 500 → error.
- Mark-paid: `closed → settled` (real), settled → no-op (settled:false), 409 visit_not_closed (EDGE-7), 403 → /403 (ownership, server-authoritative), 500 → error.
- Illegal transition rejected: settle-before-close (EDGE-7) surfaces `visit_not_closed`, no transition.

Notes on scope (this is the **fe** lane; the following are backend-owned and out of fe scope):
concurrency exactly-once emission, AUDIT_LOG writes, event emission, the in-transaction §10 gate,
and RLS/ownership enforcement. The fe surfaces the server-authoritative 409/403 outcomes; the fe
tests assert the FE renders those outcomes correctly (blocker naming children; redirect on 403;
neutral no-op on idempotent re-close/re-mark).

## Verify — [fe]

**Result: GREEN.** No code changes required; no tests added (matrix already complete). Frontend PR
merge is **DEFERRED to the Security agent** (`sensitivity: true`).

### Merge-conflict handling
- `git merge origin/main` into the detached verify worktree: **clean auto-merge, no manual conflicts.**
- `apps/web/lib/i18n/messages.ts` auto-merged via union (ka+en close-visit keys additive; parity
  guard `i18n.test.ts` re-confirmed key-set equality post-merge).
- The shared Visit Tab (`visit-tab.tsx`) and `lib/billing/visits.ts` carried this story's close /
  mark-paid additions with no sibling collision on merge. The merge brought in the caregiver dashboard
  (`us_nanuna_dashboard`) additively.
- Typecheck re-run **after** the merge: clean.

### Run results
- **Typecheck:** `pnpm --filter @nanuna/web run typecheck` → clean (0 errors).
- **Unit:** `pnpm --filter @nanuna/web test` → **26 files, 339 tests passed** (incl.
  `close_visit_client.test.ts` ×10, `visits_client.test.ts` ×14, i18n parity guard ×6, no-hardcoded-locale ×2).
- **E2E:** `playwright test close_visit.spec.ts mother_mark_paid.spec.ts` → **10 passed** (7 close/settle
  console + 3 mother self-settle). Pre-existing `my_tab.spec.ts` / `open_visit.spec.ts` cover the
  base tab states.
- `verify.spec.ts` ×2 are known Supabase-env failures unrelated to this story — ignored per charter.

### Code-review findings (Phase 3b)
- **Contract conformance:** `VisitDto` + Close/MarkPaid response/error types mirror the merged backend
  DTOs verbatim (`paymentMethod`/`settledAt`/`settledBy`, `closed`/`settled` no-op flags, 409 error
  discriminants). No drift. `blocking: 0`.
- **Correctness:** status/error mapping sound on every branch; idempotent no-op paths render neutrally
  (never as errors); `safeJson` swallows parse faults → neutral error; `AuthzRedirect` short-circuits
  render on 401/403. No off-by-one, null-deref, or falsy-zero issue (₾0.00 handled explicitly).
- **Security smells:** none. Authz is server-authoritative; the fe routes every write through
  `authzFetch` (401 → /login, 403 → /403) and paints no data on denial. The §10 gate + ownership
  re-check are backend-enforced; the fe renders the returned 409/403.
- **Advisory:** the close confirmation restates the *handoff/accrued* total as "to settle" (there is
  no GET-visit-by-id in the merged contract); on a real close the banner switches to the
  server-finalized `closedVisit.totalGel`. This is the **documented local-state-override deviation**
  and is accepted. `advisory: 1`.

### Acceptance-coverage gate (Phase 3c)
- ACs covered: **5/5 passing** (AC-1..AC-5). No uncovered AC.
- EDGEs (fe-relevant): EDGE-1/5/6/7 covered; EDGE-2 (concurrency) and EDGE-3/4 are backend/payments-owned.

### CI / routing
- `sensitivity: true` → GREEN path does **not** merge. `gh pr ready 96`; `typecheck · build` confirmed;
  test_plan committed to `feat/fe_us_close_visit`; `advance(test → security)` posted to the Administrator.
- The Security agent owns the PR #96 merge + the final `advance(security → done)`.
