---
story_id: us_child_release
status: needs-test
author: verify-engine
created: 2026-07-03
last_run: 2026-07-03
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Release to the registered mother only [layer=be]

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 release closes in_care→released + audit | spec.md | test/childcare/release.test.ts:ac1_release_closes_in_care_to_released_with_valid_mother_token | integration | ✓ passing |
| AC-2 requires registered mother's bound confirm | spec.md | release.test.ts:ac1_… (valid bound) + ac2_wrong_mother_token_is_refused + ac2b_wrong_child_token_is_refused | integration | ✓ passing |
| AC-3 no other path releases | spec.md | release.test.ts:ac3_invalid_or_missing_token_is_refused | integration | ✓ passing |
| AC-4 release triggers metering (event) | spec.md | release.test.ts:ac1_… (asserts exactly one publishReleased emission) | integration | ✓ passing |
| AC-5 each child released independently | spec.md | release.test.ts:ac5_each_child_released_independently | integration | ✓ passing |
| EDGE-1 wrong-mother / wrong-child token, audited refusal | spec.md | release.test.ts:ac2_wrong_mother_token_is_refused + ac2b_wrong_child_token_is_refused | integration | ✓ passing |
| EDGE-2 concurrent / double release (golden race) | spec.md / tech charter (MANDATORY) | test/childcare/release-race.test.ts:edge2_N_concurrent_releases_of_same_record_release_exactly_once + edge2_repeated_rounds_keep_one_checkout_per_checkin | integration (real parallel txns) | ✓ passing |
| EDGE-3 already-released / non-existent record | spec.md | release.test.ts:edge3_no_in_care_record_returns_already_released + edge3_second_release_is_idempotent_already_released | integration | ✓ passing |
| EDGE-4 expired token (far TTL boundary) | spec.md | release.test.ts:edge4_expired_token_is_refused | integration | ✓ passing |
| EDGE-4 reused/consumed token | spec.md | release.test.ts:edge4_reused_consumed_token_is_refused | integration | ✓ passing |
| CHARTER TTL near-boundary (valid within TTL) | tech.md test charter ("valid at expires_at - 1s") | release.test.ts:edge4_token_just_before_expiry_still_releases | integration | ✓ added by verify |
| CHARTER raw-PIN redaction (§M+2) | tech.md test charter | release.test.ts:redaction_raw_pin_never_appears_in_audit | integration | ✓ passing |
| RISK-1 token issuance OOS-4 | tech.md | (tests insert token rows directly per DEP-4) | — | ⚠ deferred by design — issuance is OOS-4 (mother app); tech.md fixes shape so issuance is a thin producer |
| RISK-2 PIN strength / rate-limit + lockout | tech.md | (none — Security stage owns brute-force/lockout) | — | ⚠ deferred to Security (sensitivity:true; RISK-2 explicitly "confirmed in Security") |

## Gap Analysis

- Charter item "valid at `expires_at - 1s`, refused at/after `expires_at`" — the far side
  (expired ⇒ refused) existed; the **near side** (still-live token releases) had no explicit
  boundary test. Added `edge4_token_just_before_expiry_still_releases`.
- No cross-tenant assertion is applicable: the Nanuna childcare domain has no `tenant_id` on
  custody/token rows. The multi-party isolation boundary here is the mother-binding
  `(child_id, mother_id)`, which is directly asserted by `ac2_wrong_mother` + `ac2b_wrong_child`.
- Constant-time compare (`safeHashEqual`) and rate-limit/lockout (RISK-2) are security-implementation
  properties (timing / brute-force) that are not deterministically unit-testable and are owned by the
  Security stage (`sensitivity: true`). Deferred accordingly.

### Tests added
- `edge4_token_just_before_expiry_still_releases` (TTL near-boundary — charter).

### Tests modified
- (none)

### Deferred with reason
- RISK-1 (token issuance) — OOS-4; tests insert token rows directly per DEP-4.
- RISK-2 (PIN brute-force / rate-limit / lockout) — Security stage; not deterministic in the unit suite.

## Code Review

Reviewed the diff (`childcare-release.service.ts`, `.controller.ts`, `dto/release.dto.ts`,
`childcare.events.ts`, `db/schema/custody-release-tokens.ts`, migration `0016`) against
tech.md (contract) and spec.md (ACs).

| Finding | Severity |
|---|---|
| Typed contract implemented exactly (ReleaseRequest / ReleaseResult union names, types, required-ness match tech.md §Typed Contract Slot) | — conforms |
| §M+3.5 binding enforced: token authorizes only when `code_hash` matches (constant-time) AND `token.child_id = custody.child_id` AND `token.mother_id = custody.mother_id` AND `expires_at > now()` AND `consumed_at IS NULL` | — conforms |
| `mother_id` resolved server-side from the custody row, never client input (§3) | — conforms |
| Idempotent guarded transition `UPDATE … WHERE id=$1 AND status='in_care'`; rowCount=0 ⇒ neutral `already_released` | — conforms (§M+3.3) |
| Guarded single-use consume `UPDATE … WHERE id=$tok AND consumed_at IS NULL` | — conforms (EDGE-4) |
| Audit written in-transaction for BOTH success and refusal; payloads carry only redacted status/context (no raw PIN, no hash) | — conforms (§M+2, D-5) |
| Neutral non-disclosing refusal (`{status:'refused'}`, single collapsed failure) — no field-level reason | — conforms (EDGE-1, D-5) |
| Event emitted after commit, only for the genuine winner (event non-null) ⇒ no double metering | — conforms (AC-4, EDGE-2) |
| Documented deviation: no `FOR UPDATE` row lock; relies on guarded UPDATE `WHERE status='in_care'` + consume `WHERE consumed_at IS NULL` as the serialization point. Accepted per verify brief; correctness proven by the 8-way + 3-round golden race passing. | advisory (documented, sound) |

No blocking findings. No security smells (SQL is parameterized via drizzle `sql` template;
service-role-only RLS on tokens; raw code never stored/logged).

## Acceptance-coverage gate (Phase 3c)

- ACs: 5/5 mapped to passing tests — **PASS**.
- EDGEs: 4/4 mapped to passing tests — **PASS**.
- No uncovered AC or EDGE.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-03 | pass | 0 | Full `@nanuna/api` suite: 50 files / 413 tests passed (exit 0), incl. golden release race (real parallel txns) + added TTL near-boundary. Typecheck clean. DB_POOL_MAX=6, serialized single-runner. |

## Failure Log

(none)

## Coverage Summary

- ACs covered: 5/5 (all passing)
- EDGEs covered: 4/4 (all passing)
- RISKs tested: 0/2 (RISK-1 OOS-4 issuance; RISK-2 deferred to Security — sensitivity:true)
- Golden tests: EDGE-2 double-release golden race passing (8-way concurrent + 3 repeated rounds)
- Code review: 0 blocking, 1 advisory (documented FOR-UPDATE-removal deviation, accepted)
</content>
</invoke>
