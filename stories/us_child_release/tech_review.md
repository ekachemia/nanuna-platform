---
story_id: us_child_release
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Release to the registered mother only

## Traceability
| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 close in_care → released, stamp check_out_at + audit | yes — Approach steps 3,5; guarded UPDATE | yes — Happy path #1 | ok |
| AC-2 requires registered mother app-confirm bound to mother_id | yes — step 2 token.child_id=custody.child_id AND token.mother_id=custody.mother_id | yes — Happy path #1 | ok |
| AC-3 no other release path | yes — token-only; no operator override (D-4); refuse otherwise | yes — Failure "no token / invalid"; EDGE-1 | ok |
| AC-4 release triggers metering | yes — emit childcare.custody.released w/ authoritative timestamps | yes — Happy path #1 (event emitted); EDGE-2 (exactly one emission) | ok |
| AC-5 each child released independently | yes — one child per call, others untouched | yes — Happy path #2 | ok |
| EDGE-1 wrong-mother/wrong-child token | yes — binding check fails → neutral refuse, audited | yes — Failure EDGE-1 | ok |
| EDGE-2 double/concurrent release (§M+3.3) | yes — idempotent guarded UPDATE WHERE status='in_care' | yes — Failure EDGE-2 MANDATORY real-parallel | ok |
| EDGE-3 already-released / non-existent | yes — neutral already_released, no second check_out_at | yes — Boundary "already-released" | ok |
| EDGE-4 expired / reused token | yes — expires_at + consumed_at checks | yes — Boundary TTL boundary + reused | ok |

## Findings

### F-1 (advisory · concurrency) — Token consume is not strictly bound to the winning release transaction
The transition (step 3, guarded UPDATE) and the token consume (step 4, `UPDATE ... WHERE consumed_at
IS NULL`) are described as sequential statements in one transaction. The §M+3.3 single-check-out
guarantee comes from the guarded UPDATE on `custody_records` (sound), and the token's single-use comes
from its own guarded UPDATE (sound). The order is correct, but tech.md does not state what happens if
the custody UPDATE succeeds (rowCount=1) while the token consume races to rowCount=0 (already consumed
by a concurrent attempt). In one transaction this cannot interleave to a wrong end state, but the
explicit ordering invariant ("consume only after the row flips; if the flip is a no-op, do not consume
the token") should be written so build cannot reorder them. **Suggested fix:** state that token
consume is conditional on the custody flip having occurred in this transaction. **Ref:** §M+3.5 /
§M+3.3 / EDGE-2

### F-2 (advisory · contract) — Token lookup-by-hash can false-refuse on PIN collision
Step 2 looks the token up "by `code_hash`" then checks the `(child_id, mother_id)` binding. A short
PIN means `code_hash` is **not** unique across concurrently-active tokens, so a lookup that fetches a
single row by hash could return a different mother's same-PIN token and miss the valid one — a false
refusal (availability), **not** a mis-release (the binding check still prevents releasing to the wrong
mother, so §M+3.5 safety holds). **Suggested fix:** scope the token lookup by the target custody's
`child_id`/`mother_id` (i.e. `WHERE child_id=$ AND mother_id=$ AND code_hash=$ AND consumed_at IS NULL
AND expires_at>now()`) rather than by hash alone, so a PIN collision cannot suppress a valid token.
**Ref:** AC-2 / EDGE-4 / RISK-2

## Verdict
pass: every AC and EDGE is addressed and charter-covered. The §M+3.5 mother-only-release rule is
genuinely enforced — release authorizes only on a single-use, TTL-bounded, hashed token bound to BOTH
`child_id` and `mother_id`, with no operator-override path in v1 (D-4) and neutral, audited refusals
(D-5). The §M+3.3 one-check-out-per-check-in guarantee is an idempotent guarded UPDATE with a mandatory
non-skippable real parallel-transaction test (EDGE-2) asserting exactly one `released` audit and
exactly one metering emission (no double-meter). `sensitivity: true` is correct — mis-release is the
highest-impact failure in the system and the token is a credential; the design correctly self-flags
`security-required`. Two advisory notes (token-consume ordering, hash-lookup false-refuse); 0
blocking — advancing to dev.
