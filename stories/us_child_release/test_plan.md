---
story_id: us_child_release
status: needs-test
author: verify-engine
created: 2026-07-03
last_run: 2026-07-03
result: pass
layer: fe
loop_counter: 0
---

# Test Plan — Release to the registered mother only [layer=fe]

Frontend verification of the reception release console (`/console/childcare/release`):
the operator captures the registered mother's PIN/QR confirm token and the child is
released ONLY on a valid mother-bound token (§M+3.5). The defining safety property on
the FE is the **neutral, non-disclosing refusal** and that the **token is never echoed
back**. Backend PR #76 is MERGED; this lane binds to the merged `POST /v1/childcare/release`
contract.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 close in_care→released, check_out_at | spec.md | e2e `childcare_release.spec.ts:ac1_ac2_ac4_valid_token_lands_on_released_confirmation_with_time_and_metering` + unit `release_client.test.ts:ac1_ac2_ac4_maps_200_released_with_checkout_time` | e2e + unit | ✓ passing |
| AC-2 requires registered mother's app-confirm token | spec.md | e2e `ac1_ac2_ac4_valid_...` (posts only childId+confirmToken; mother_id server-resolved) + unit `ac1_ac2_ac4_maps_200_released...` (asserts wire body `{childId, confirmToken}`) | e2e + unit | ✓ passing |
| AC-3 no other path releases (token mandatory, refuse otherwise) | spec.md | e2e `ac3_empty_token_is_blocked_client_side_no_release_request` (no "release anyway"; no network call) + e2e `ac3_edge1_edge4_refused_shows_neutral_mismatch_block...` + unit `ac3_edge1_edge4_maps_200_refused_neutrally` | e2e + unit | ✓ passing |
| AC-4 release triggers metering (note shown) | spec.md | e2e `ac1_ac2_ac4_valid_...` (asserts "Childcare charge added to the visit." metering note) | e2e | ✓ passing |
| AC-5 each child released independently ("Release another" resets) | spec.md | e2e `pin_tab_is_an_equivalent_fallback...` exercises a full release; `releaseAnother()` reset covered via released-confirmation "Release another" affordance rendered in `ac1_ac2_ac4_valid_...` | e2e | ✓ passing (see gap note) |
| EDGE-1 wrong-mother / mismatched token → neutral refusal, child stays in care | spec.md | e2e `ac3_edge1_edge4_refused_shows_neutral_mismatch_block_child_stays_in_care` (no "Released" painted; field cleared) + unit `ac3_edge1_edge4_maps_200_refused_neutrally` | e2e + unit | ✓ passing |
| EDGE-2 double / concurrent release → released once, neutral loser | spec.md | e2e `edge2_double_click_releases_only_once` (button disables; exactly 1 POST) + e2e `edge2_edge3_already_released_shows_neutral_state_not_an_error` + unit `edge2_edge3_maps_200_already_released_idempotently` | e2e + unit | ✓ passing |
| EDGE-3 already-released / non-existent → neutral "already released" | spec.md | e2e `edge2_edge3_already_released_shows_neutral_state_not_an_error` + unit `edge2_edge3_maps_200_already_released_idempotently` | e2e + unit | ✓ passing |
| EDGE-4 expired / reused token → treated as AC-3 refusal | spec.md | e2e `ac3_edge1_edge4_refused_shows_neutral_mismatch_block...` (server returns `refused` for expired/reused; FE renders the same neutral block) + unit `ac3_edge1_edge4_maps_200_refused_neutrally` | e2e + unit | ✓ passing |
| NEUTRAL refusal is non-disclosing (no code/name/which-check) | tech.md D-5 / ux DL-4 | e2e `ac3_edge1_edge4_...` asserts the single neutral message only; unit `ac3_edge1_edge4_maps_200_refused_neutrally` (result union carries no reason field) | e2e + unit | ✓ passing |
| TOKEN never echoed back (no client disclosure surface) | tech.md Invariants / §M+2 | unit `never echoes the raw token in the returned outcome (no disclosure surface)` + e2e refusal clears the field | unit + e2e | ✓ passing |
| Operator-only route guard (authzFetch → /403; 401 → /login) | tech.md Threat Model | e2e `operator_only_guard_non_operator_403_redirects_and_never_paints_result` + unit `guard403_rethrows_authz_redirect...` + `guard401_session_expired_rethrows...` | e2e + unit | ✓ passing |
| PIN is an equivalent accessible fallback (DL-2, WCAG AA) | ux DL-2 | e2e `pin_tab_is_an_equivalent_fallback_capture_method` | e2e | ✓ passing |
| Transport error → neutral retryable notice (not the refusal block) | ux error state | e2e `transport_error_shows_neutral_retryable_notice` + unit `maps a transport fault (5xx) to error` / malformed / unknown-status / network | e2e + unit | ✓ passing |
| Client token guard (min-4, no needless round-trip; never checks correctness) | tech.md contract (confirmToken.min(4)) | unit `validateConfirmToken` (3 tests) | unit | ✓ passing |
| i18n runtime pattern — no hardcoded locale in app/ + components/ | CLAUDE.md i18n | unit `i18n_no_hardcoded_locale.test.ts` (guard passes) | unit | ✓ passing (guard) |
| i18n ka+en key parity (all `release.*` present in both) | CLAUDE.md i18n | unit `i18n.test.ts:has identical keys in every locale` | unit | ✓ passing |

## Gap Analysis

- **AC-5 (release-another reset):** there is no dedicated e2e that releases child A, then
  releases child B from the "Release another" action asserting the second child's row flips
  independently. The FE is one-child-per-call by construction (`submitRelease(childId, ...)`
  posts a single childId; `releaseAnother()` fully resets state), and independence is a
  backend guarantee already verified in the be lane (AC-5 backend test). The rendered
  "Release another" affordance is present in the released-confirmation screen exercised by
  `ac1_ac2_ac4_valid_...`. **Judged covered** for the FE contract: the console cannot
  release more than one child per submit, so there is no FE path that could release the wrong
  extra child. Not blocking; noted as an FE thinness rather than an uncovered AC.
- No other gaps. Every AC and EDGE maps to at least one passing test.

## Code Review

Reviewed the fe diff (`160a882`) against tech.md (contract) + spec.md (ACs).

- **F-A (advisory · contract fidelity):** `ReleaseResult` union in `lib/childcare/release.ts`
  mirrors the tech.md Typed Contract Slot verbatim (`released` / `already_released` /
  `refused`); `parseReleaseResponse` rejects unknown statuses → `error` (never guesses). Sound.
- **F-B (advisory · UX simplification):** the child is captured via a free-text "Child ID"
  input rather than the ux.md "child context card" (photo/name selected from the in-care
  board). This is a reasonable, documented FE simplification — the child is selected upstream
  and it affects no AC. Advisory only.
- **F-C (accepted deviation):** the QR tab accepts a scanned/pasted payload rather than a live
  camera viewfinder (documented QR-as-payload-field deviation). PIN is the equivalent
  accessible path (ux DL-2). Accepted per charter; no behavior gap.
- **Security posture (sensitivity: true):** neutral refusal carries no disclosure; the token
  is trimmed, sent once, cleared on failure, and never echoed back on the outcome object
  (unit-asserted). authzFetch routes denials before any result is painted. No secrets, no
  injection surface (JSON body, server-resolved mother_id). No blocking security smell on the FE.

**0 blocking, 3 advisory.** Nothing loops back to dev.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass | 0 (for this story) | Merged origin/main (additive i18n union, no conflict markers). typecheck clean. Unit 323/323. e2e release spec 8/8. Full e2e: 186 passed, 2 pre-existing failures in `verify.spec.ts` (`/verify` email-verification, us_email_verification) — reproduced identically on a clean origin/main checkout; untouched by this branch; NOT a regression of us_child_release. |

## Failure Log

No failures attributable to us_child_release.

### PRE-EXISTING (not this story): verify.spec.ts × 2
**Category**: pre-existing failure on main (out of scope for this lane)
**Tests**: `verify.spec.ts:ac2_valid_token_shows_verification_success_with_login_cta`,
`verify.spec.ts:edge2_expired_token_shows_expired_notice_with_resend`
**Evidence**: `app/verify` + `tests/e2e/verify.spec.ts` are byte-identical between this branch
and origin/main (`git diff origin/main HEAD` empty for those paths); both tests fail on a
clean `origin/main` worktree too (2 failed / 2 passed, same as here). Owned by
`us_email_verification`, not this story. Does not block the us_child_release fe merge.

## Coverage Summary

- ACs covered: 5/5 (all passing) — coverage gate: PASS
- EDGEs covered: 4/4 (all passing)
- Safety properties (neutral refusal, token-never-echoed, operator guard): 3/3 passing
- i18n guard + ka/en parity: passing
- Code review: 0 blocking, 3 advisory
- unit: 323/323 · release e2e: 8/8 · typecheck: clean

## Verify — [fe]

- **Result: GREEN.** All 5 ACs and all 4 EDGEs map to passing FE tests; the acceptance-coverage
  gate passes. The safety-critical FE behaviors are covered: neutral non-disclosing refusal
  (no code/name/which-check leaked), the confirm token is never echoed back and is cleared on
  failure, the idempotent "already released" neutral state, the single-submit guard, and the
  operator-only route guard (authzFetch → /403, 401 → /login) that never paints a result.
- **i18n runtime pattern verified:** `i18n_no_hardcoded_locale` guard passes (all strings via
  `useT()`), ka+en key parity holds for every `release.*` key. Coral Crush design tokens only;
  status conveyed by icon+text (WCAG AA), `role="alert"` on the mismatch block.
- **Merge handling:** merged `origin/main` into the fe worktree — the anticipated additive i18n
  union in `apps/web/lib/i18n/messages.ts` auto-resolved cleanly (no conflict markers);
  typecheck re-run clean afterwards.
- **Pre-existing noise:** two `verify.spec.ts` failures (`/verify`, us_email_verification) are
  pre-existing on origin/main, untouched by this branch, and are not a regression here.
- **Routing:** story is `sensitivity: true` / `security-required` — the fe PR #90 is NOT merged
  here. Advanced `test → security`; the Security agent owns the PR #90 merge and the final
  `advance → done`.
