---
story_id: us_child_checkin_assign
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: fe
loop_counter: 0
---

# Test Plan — Check-in & assign a Nanuna (ratio-capped) [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 check-in opens in_care custody on the mother's open visit | spec.md | test/childcare/checkin.test.ts:ac1_check_in_opens_in_care_custody_on_open_visit | integration | ✓ passing |
| AC-2 Nanuna auto-assigned from under-cap pool | spec.md | test/childcare/checkin.test.ts:ac2_nanuna_auto_assigned_from_under_capacity_pool | integration | ✓ passing |
| AC-3 assignment past ratio cap blocked | spec.md | test/childcare/checkin.test.ts:ac3_third_child_on_a_nanuna_who_reaches_cap_is_blocked | integration | ✓ passing |
| AC-4 child already in care cannot be checked in again | spec.md | test/childcare/custody-integrity-race.test.ts:race_serial re-check-in after a live in_care returns already_in_care | integration | ✓ passing |
| AC-5 each child gets its own custody record | spec.md | test/childcare/checkin.test.ts:ac5_each_child_gets_its_own_custody_record_on_the_same_visit | integration | ✓ passing |
| AC-6 assigned Nanuna can read child's safety-critical data | spec.md | test/childcare/checkin.test.ts:ac6_checked_in_child_sensitive_fields_are_present_for_the_assignment | integration | ✓ passing |
| EDGE-1 ratio-cap race (§M+3.6) — GOLDEN | spec.md / tech charter (non-skippable) | test/childcare/ratio-cap-race.test.ts (2 tests, real parallel txns) | concurrency | ✓ passing |
| EDGE-2 double check-in same child (§M+3.3) — GOLDEN | spec.md / tech charter (non-skippable) | test/childcare/custody-integrity-race.test.ts (3 tests, real parallel txns) | concurrency | ✓ passing |
| EDGE-3 no open visit for mother | spec.md | test/childcare/checkin.test.ts:edge3_check_in_without_open_visit_is_refused_no_custody_row | integration | ✓ passing |
| EDGE-4 no caregiver available at all | spec.md | test/childcare/checkin.test.ts:edge4_no_active_nanuna_blocks_with_no_orphaned_row + ac3 (boundary) | integration | ✓ passing |
| CHARTER: archived child rejected | tech.md test charter | test/childcare/checkin.test.ts:archived_child_check_in_is_rejected_with_no_custody_row | integration | ✓ passing |
| CHARTER: archive ∥ check-in race (D-6, §M+3.3) — GOLDEN | tech.md test charter (non-skippable) | test/profiles/archive-checkin-race.test.ts (3) + test/profiles/reception-archive-checkin-race.test.ts (3), real parallel txns | concurrency | ✓ passing |
| CHARTER: mother_id/visit_id server-resolved, not from body (§3) | tech.md test charter | test/childcare/checkin.test.ts:mother_id_and_visit_id_are_server_resolved_... | integration | ✓ passing |
| CHARTER: AC-3 boundary (1<2 ok, 2 not <2 blocked) | tech.md test charter | test/childcare/checkin.test.ts:ac3_third_child_on_a_nanuna_who_reaches_cap_is_blocked | integration | ✓ passing |
| CHARTER: audit per check-in (§M+2) | tech.md test charter | asserted in ac1 (auditCount==1) + custody-integrity-race (checkedInAudits==1) | integration | ✓ passing |

## Golden races (both DB-enforced, real parallel transactions — non-skippable)

- **§M+3.6 ratio cap ≤ 2 (advisory-lock authority):** `ratio-cap-race.test.ts` fires N concurrent
  check-ins; `checkedIn==cap(2)`, rest `ratio_cap_reached`; the primed nanuna's in_care count
  `<= 2` always; `inCareCount(fresh)==2` (DB authoritative). Never exceeds cap. ✓
- **§M+3.3 custody integrity (partial-unique authority):** `custody-integrity-race.test.ts` fires N
  concurrent check-ins of the SAME child; exactly one `checked_in`, N-1 `already_in_care`; exactly
  one `in_care` row; exactly one checked_in audit. Repeated rounds hold the invariant. ✓
- **Archive ∥ check-in (D-6 cooperating `children` FOR UPDATE):** both interleavings; a child is
  never both `archived` and `in_care`; loser gets its defined rejection. ✓ (both the mother-self and
  reception-operator archive paths)

## Gap Analysis

No coverage gaps. Every AC and EDGE maps to at least one passing test. Both mandatory golden races
plus the archive ∥ check-in cooperating-lock race are present with real parallel transactions. No
tests were added (the build engine's suite was already complete against the charter); test-hygiene
fixes were applied (below).

## Documented deviation — validated (not blocking)

The build's assignment uses a **fixed nanuna-id lock-acquisition order** (`ORDER BY id ASC`) instead
of the D-4 tie-break (fewest current / longest-idle). This is CORRECT under concurrency: every
transaction acquires the per-nanuna advisory locks in the same order, so no wait cycle (deadlock) can
form. AC-2 only requires *an* under-cap caregiver, so the tie-break is a best-effort nicety; the
deviation trades it for deadlock-freedom. Validated as sound; not blocked. (RISK-1 in tech.md.)

## Code Review (Phase 3b)

Reviewed the full diff (services/api/src/modules/childcare/*, supabase/migrations/0013_custody.sql,
drizzle schema) against tech.md + spec.md.

| Finding | Severity |
|---|---|
| DTO/contract conformance — matches Typed Contract Slot; adds a `not_found` result variant for a missing/cross-mother child (additive, sensible; not a drift) | advisory |
| Both golden races DB-enforced exactly as designed (partial-unique + advisory-lock+count+conditional-insert) | conformant |
| Cooperating `children FOR UPDATE` + `archived_at IS NULL` present; serializes archive ∥ check-in | conformant |
| Tenancy: mother_id/visit_id/nanuna_id server-resolved; RolesGuard {reception_admin,nanuna}; RLS scopes nanuna reads to own in_care; audit in-transaction | conformant |
| Fixed nanuna-id lock order (deviation) — correct under concurrency, deadlock-free | advisory (validated) |

**Blocking findings: 0. Advisory: 2.**

## Test-hygiene fixes applied (verify engine may modify tests)

Now that `us_child_checkin_assign` OWNS `public.custody_records` (migration 0013), three
pre-existing tests that assumed the table was absent / stood up a throwaway copy were corrected so
they neither churn the shared table nor hold a stale absent-table premise:

1. **test/profiles/archive-checkin-race.test.ts** — no longer `CREATE TABLE`/`DROP TABLE
   public.custody_records`; now `ensureCustodyTable(sql)` (the real migrated table), seeds a real
   nanuna + open visit so the cooperating check-in inserts a FULL valid custody row, and cleans up
   its OWN ROWS only. TOCTOU archive∥check-in assertions unchanged.
2. **test/profiles/reception-archive-checkin-race.test.ts** — identical hygiene fix (same
   create/drop churn on the desk-operator archive path).
3. **test/profiles/archive-child.test.ts** — was a REGRESSION: its `beforeAll` asserted
   `to_regclass('public.custody_records') IS NULL` (table absent) and the AC-5 test framed the guard
   as short-circuiting on an absent table. With 0013 applied the table now EXISTS, so that assertion
   failed. Fixed to assert the table IS present (self-healing via `ensureCustodyTable`) and reframed
   AC-5 to exercise the guard's ACTIVE EXISTS path (present table, no in_care row ⇒ archive
   proceeds). This is a test bug (stale assumption), not a code defect — the archive guard is
   correct.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass (after hygiene fix) | 0 | full API suite; 41 files / 341 tests pass. First pass surfaced 1 pre-existing regression (archive-child stale absent-table assertion), fixed as a test bug; re-run all green. No EMAXCONNSESSION retries needed. DB_POOL_MAX=6. |

## Coverage Summary

- ACs covered: 6/6 (all passing) — acceptance-coverage gate: PASS
- EDGEs covered: 4/4 (all passing)
- RISKs tested: RISK-1 (ratio-cap procedural) covered by EDGE-1 golden race; RISK-2 (advisory-lock key space) exercised implicitly by the ratio-cap race
- Golden tests: all passing (ratio cap, custody integrity, archive ∥ check-in — real parallel txns)
- Full suite: 41 files / 341 tests passing, 0 failing, 0 skipped

---

## Verify — [fe]

_Verify engine (fe), 2026-07-02, requester ekachemia, PR #69, loop_counter 0._

Frontend lane binds to the MERGED backend surface (`POST /v1/childcare/checkin`, PR #66 merged
to main). Branch `feat/fe_us_child_checkin_assign` was up-to-date with `origin/main` (0 behind,
1 ahead) — **no merge from main was needed, so no `messages.ts` union conflict arose.** The FE
diff is purely additive (6 files, +1020 −0).

### FE Coverage Matrix

The frontend surface implements the check-in console + result screens. Backend-only invariants
(DB races, RLS, audit) are proven by the be section above; the fe lane proves each AC/EDGE is
**reachable and correctly rendered** through the merged contract.

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 in-care confirmation (assigned caregiver + check-in time surfaced) | spec.md | e2e `childcare_checkin.spec.ts:ac1_ac2_single_child_lands_on_in_care_confirmation_with_caregiver` + unit `checkin_client.test.ts:ac1_ac2_maps_200_checked_in_with_assigned_nanuna_and_time` | e2e + unit | ✓ passing |
| AC-2 Nanuna auto-assigned (FE never picks; shows server's nanunaId; only childIds on wire, §3) | spec.md | same as AC-1 (asserts `{ childIds }` is the only body; nanunaId comes back on the result) | e2e + unit | ✓ passing |
| AC-3 ratio-cap whole-screen block ONLY when all children cap-blocked ("No child was checked in", retry) | spec.md | e2e `ac3_edge4_all_at_cap_shows_whole_screen_block_nothing_checked_in` + unit `ac3_edge4_maps_ratio_cap_reached_result` + `allBlocked` truth table | e2e + unit | ✓ passing |
| AC-4 already-in-care shown INLINE per-child (not the cap block) | spec.md | e2e `ac4_edge2_already_in_care_shows_inline_blocked_outcome` + unit `ac4_edge2_maps_already_in_care_result` + `allBlocked([already])==false` | e2e + unit | ✓ passing |
| AC-5 per-child independence (mixed batch: some assigned, some blocked; no batch failure) | spec.md | e2e `ac5_mixed_batch_shows_per_child_assigned_and_blocked_rows` + unit `ac5_maps_per_child_results_independently_some_ok_some_blocked` + `partitionResults` | e2e + unit | ✓ passing |
| AC-6 assigned Nanuna reads safety-critical data | spec.md | **backend/RLS-owned (be section).** No FE surface for the care-card read is built in this fe story (ux Q-3 inline link is a downstream care-card, out of this console's scope) — nothing to render/gate here; RLS is authoritative. | n/a (be) | ✓ (be) |
| EDGE-1 ratio-cap race | spec.md | DB-authoritative (be golden race). FE proves the loser's `ratio_cap_reached` renders + double-click submits ONCE: e2e `edge1_double_click_checks_in_only_once` (posts==1) | e2e | ✓ passing |
| EDGE-2 double check-in same child | spec.md | DB-authoritative (be golden race). FE surfaces the loser's `already_in_care` inline (AC-4 test) | e2e + unit | ✓ passing |
| EDGE-3 no open visit → full-screen "Open a visit first", no control | spec.md | e2e `edge3_no_open_visit_shows_full_screen_notice_no_control` + unit `edge3_maps_409_no_open_visit_whole_request_refusal` | e2e + unit | ✓ passing |
| EDGE-4 no caregiver available | spec.md | same whole-screen cap block as AC-3 (`ratio_cap_reached` for all) | e2e + unit | ✓ passing |
| Operator-only route guard (non-operator 403 → /403, never paints a result) | tech.md Threat Model | **GAP FILLED** — e2e `operator_only_guard_non_operator_403_redirects_and_never_paints_result` + unit `guard403_rethrows_authz_redirect_and_routes_to_403_never_paints_result` + `guard401_session_expired_rethrows_authz_redirect_to_login...` | e2e + unit | ✓ passing (added) |
| child_archived / not_found inline per-child outcomes | tech.md contract | unit `maps child_archived and not_found results verbatim`; BLOCKED_LABEL renders each via i18n | unit | ✓ passing |
| i18n runtime pattern — all strings via `useT()`, no hardcoded locale | CLAUDE.md Stack (Georgian+English) | unit `i18n_no_hardcoded_locale.test.ts` (guard scans app/+components/, 0 offenders) + `i18n.test.ts` (ka/en key parity, no empty strings) | unit (guard) | ✓ passing |
| Loading / error / empty / success states reachable | ux.md | busy submit (`aria-busy`, disabled), server-error `role=alert`, empty-selection client guard, in-care confirmation, cap block, per-child result — all covered across the e2e + unit specs above | e2e + unit | ✓ passing |

### Cap-block semantics (the critical one)

`allBlocked(results)` returns true **iff** `results.length > 0 && every result is `ratio_cap_reached``.
Verified by the unit truth table (`ac1_ac2..` region): `[cap]`→true, `[cap,cap]`→true,
`[already]`→false, `[cap,already]`→false, `[assigned,cap]`→false, `[assigned]`→false, `[]`→false.
So the whole-screen "No caregiver available" block appears ONLY when every child is cap-blocked;
any `already_in_care` / `child_archived` / `not_found` / success outcome forces the itemized
per-child result list instead (AC-5). Confirmed end-to-end (e2e AC-3 whole-screen vs AC-4 inline
vs AC-5 mixed). ✓

### Gaps filled (verify added)

1. **Operator-only route guard (tech.md Threat Model / IDOR gate) was asserted only in a docblock,
   never tested.** Added:
   - unit `guard403_rethrows_authz_redirect_and_routes_to_403_never_paints_result` — `submitCheckin`
     on a 403 `{forbidden}` calls `redirect("/403")` and RETHROWS `AuthzRedirect` (does NOT swallow
     to the neutral `error` state, which would paint the entry screen).
   - unit `guard401_session_expired_rethrows_authz_redirect_to_login...` — 401 `{session_expired}`
     routes to `/login` (return-to preserved), also rethrows.
   - e2e `operator_only_guard_non_operator_403_redirects_and_never_paints_result` — a non-operator
     submitting is redirected to `/403`; neither a confirmation nor a transport-error notice paints.
   These prove the FE defense-in-depth gate (backend RolesGuard + RLS remain authoritative).

### Code Review (Phase 3b) — fe diff

Reviewed `apps/web/app/console/childcare/checkin/{page,checkin-console}.tsx`,
`apps/web/lib/childcare/checkin.ts`, `apps/web/lib/i18n/messages.ts`.

| Finding | Severity |
|---|---|
| Contract types mirror the merged backend DTO verbatim (`CheckinChildResult` incl. `not_found`); only `{ childIds }` on the wire — mother_id/visit_id/nanuna_id never sent (§3) | conformant |
| Cap-block-only-when-all-cap (`allBlocked`) correct; AC-5 per-child partition correct | conformant |
| authz gate: `submitCheckin` rethrows `AuthzRedirect`, never paints a denial; routes 403→/403, 401→/login | conformant (now tested) |
| i18n: every string via `useT()`; ka+en parity (existing parity test); no-hardcoded-locale guard passes; no raw hex (Coral Crush tokens `var(--color-*)`/`var(--space-*)`) | conformant |
| single-submit guard (`if (submitting) return` + disabled/aria-busy) is UX defense-in-depth; DB is authoritative | conformant |
| `checkin.result.done` and `checkin.confirm.since` i18n keys defined but unused in the component | advisory (dead keys, harmless) |

**Blocking findings: 0. Advisory: 1 (unused i18n keys).**

### Run Results (fe)

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass | 0 (in-story) | typecheck clean; unit **243/243** (was 241; +2 authz-guard tests) incl. i18n guard + parity; checkin e2e **8/8** (was 7; +1 operator-guard). Full web e2e: 149 passed, 2 failed in `verify.spec.ts` (`us_mother_signup`) — **out of lane, pre-existing, environmental** (no local `NEXT_PUBLIC_SUPABASE_URL`; this fe branch touches zero verify files). CI `typecheck · build` = PASS. |

### CI status (PR #69)

- **`typecheck · build`: PASS** (authoritative gate).
- Vercel: advisory-only now (fails on a commit-email→account mapping, not code); Vercel Preview Comments: pass.

### Coverage Summary (fe)

- ACs covered: 6/6 — acceptance-coverage gate: **PASS** (AC-6 is backend/RLS-owned; no FE surface in this console story).
- EDGEs covered: 4/4 (EDGE-1/2 DB-authoritative, FE renders the outcomes + double-click guard).
- Threat-model FE gate: operator-only route guard now covered (gap filled).
- i18n: `useT()` everywhere, ka+en parity, no-hardcoded-locale guard PASS, no raw hex.
- Code review: 0 blocking, 1 advisory.
- Tests added (fe): 3 (2 unit authz-guard + 1 e2e operator-guard). Tests modified: 0.
- Result: **GREEN**. Story is `sensitivity: true` → routing to Security (fe PR #69 merge deferred to Security agent).
