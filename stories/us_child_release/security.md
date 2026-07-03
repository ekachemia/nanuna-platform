---
story_id: us_child_release
status: findings-confirmed
author: security-agent
created: 2026-07-03
loop_counter: 1
triggered_by: "child SAFETY — token-bound mother-only child release (§M+3.5); highest sensitivity"
---

# Security Review — Release to the registered mother only

<!-- Generated because tech.md sets sensitivity: true. -->

## Scope

Authorized testing of the tech.md § Threat Model pain points for §M+3.5 token-bound
child release. Environment: **live dev DB** (services/api/.env, migrations 0001–0021),
via the real `ChildcareReleaseService` driven against Postgres with the fake-auth
harness + `seedAuthUser`. No production. All seeded users/children/custody/tokens/audit
rows cleaned up (verified 0 leftover).

Realms exercised: **Auth (token model), PII/child-safety, Tenancy/binding, Admin/operator bypass, Audit integrity.**

Surface reviewed:
- `POST /v1/childcare/release` — `childcare-release.controller.ts`
- `ChildcareReleaseService.release` / `verifyTokenBinding` / `audit` — `childcare-release.service.ts`
- `dto/release.dto.ts` (`ReleaseRequest.confirmToken`)
- `supabase/migrations/0016_custody_release_tokens.sql` (token store + RLS)

Tests added on branch `feat/fe_us_child_release`:
- `services/api/test/childcare/release-security-probe.test.ts` (6 adversarial probes — all pass, documenting current behaviour)
- Baseline: existing `release.test.ts` (11 tests) + `release-race.test.ts` (EDGE-2 golden race, 2 tests) re-run green.

## Findings

### Finding SEC-1 — No rate-limit / lockout on repeated failed release tokens (brute-force)

**Severity:** high

**Location:** `services/api/src/modules/childcare/childcare-release.service.ts` (`release` / `verifyTokenBinding`); `childcare-release.controller.ts`; token floor in `dto/release.dto.ts` (`confirmToken: z.string().min(4)`).

**Description:**
The tech.md § Threat Model lists **"Token guessing / brute force (PIN) — likelihood med, impact critical"** with the required mitigation *"Hashed at rest; short TTL; single-use; **rate-limit release attempts per child; lockout after N failures**"*, and § Controls required mandates *"Rate-limit + lockout on repeated failed tokens per child/operator (brute-force defense)."*

This control is **not implemented**. There is no attempt counter, no per-child/per-operator throttle, and no lockout anywhere in the release path (contrast: the identity module *does* implement login lockout via `login_attempts` — the release path has no equivalent).

Reproduced (`probe_brute_force_repeated_wrong_guesses_behaviour`):
```
[brute-force probe] attempts=25 refusals=25 throttled=0 correctStillReleasesAfterFailures=true
```
- 25 consecutive wrong guesses against the same `in_care` child were all accepted as plain refusals; **0** were throttled or locked out.
- After 25 failures the **correct token still released the child** — guessing is not bounded by attempt count.
- Every failed attempt is audited (`release_refused`), so the safety trail is intact, but nothing *blocks* continued guessing.

Why this is exploitable (not merely theoretical):
- The confirm token acceptance floor is `min(4)` with **no server-side entropy/format enforcement**; the spec/tech describe a **short desk-friendly PIN** (D-1 / RISK-2). A 4–6 digit PIN is a 10^4–10^6 space.
- The only bounding controls are TTL (default 300s) + single-use + binding. With **no attempt cap**, an attacker gets unlimited guesses per window and unlimited fresh windows. Observed sequential rate over the shared pooler was ~1.5 attempts/s (~450 guesses / 300s window); a parallelised attacker against the HTTP endpoint would be far faster. A short PIN is brute-forceable within its own lifetime, and trivially across windows.
- Asset at risk is **a child** (mis-release), the highest-impact failure in the system. This is precisely the vector the threat model flagged critical and the design-critic set `security-required` to have this stage exercise.

**Recommendation (build engine — do not let me fix it):**
Implement per-child (and/or per-operator) failed-attempt rate-limiting + lockout for release, mirroring the identity `login_attempts` pattern:
- Count failed release attempts per `child_id` (and/or presenting operator) in a small table or existing audit-derived counter, under a row lock, atomically as part of the release transaction.
- After N failures within a window (recommend N≤5, matching identity's 5/15-min), refuse further attempts for that child until a cooldown elapses — returning the **same neutral `refused`** shape (do not add a distinguishing "locked" signal that would itself be an oracle; a locked child is refused identically).
- Additionally/alternatively raise the effective guess-space: enforce a minimum token entropy server-side (e.g. QR carries a high-entropy value; if a numeric PIN is retained, enforce ≥6 digits AND the lockout above). Lockout is the mandated control and is required regardless.
- Keep auditing every refusal (already correct).

**Status:** open

<!-- Confirmed, reproduced, blocks merge. -->

---

## Controls Verified

Every control from tech.md § Threat Model § Controls required:

| Control | Verified | Notes |
|---|---|---|
| Token hashed at rest, single-use, TTL-bounded, bound to (child_id, mother_id) | **yes** | sha256 at rest (raw never stored/logged); single-use enforced by guarded `consumed_at IS NULL` update; TTL `expires_at > now()`; binding requires `token.child_id = custody.child_id AND token.mother_id = custody.mother_id`. Probes `probe_success...never_contain_raw_token`, `probe_valid_token_cannot_release_a_different_childs_record` + functional wrong-mother/wrong-child/expired/reused tests all confirm. |
| Rate-limit + lockout on repeated failed tokens per child/operator (brute-force defense) | **no** | **SEC-1** — not implemented; 25 wrong guesses never throttled, correct token still releases. |
| Neutral refusal messaging (no disclosure) | **yes** | `probe_all_refusal_modes_return_identical_neutral_shape`: wrong-code / wrong-mother / wrong-child / expired / reused all serialize byte-identically to `{result:{status:'refused'}}`. `probe_refusal_response_carries_no_pin_no_identity_no_reason`: no PIN, no mother id, no failure reason in the response. No field-level reason. |
| Audit success AND refusal (§M+2) | **yes** | `childcare.custody.released` on success and `childcare.custody.release_refused` on every refusal, written IN the release transaction (audit failure rolls back the release). Raw PIN and hash absent from before/after payloads. |
| Guarded idempotent transition (EDGE-2 parallel-transaction test non-skippable) | **yes** | `release-race.test.ts` golden race passes: N concurrent releases of the same record → exactly one `released`, one `check_out_at`, one audit, one metering emission; losers are neutral `already_released`. No double metering. |
| Constant-time token compare / no timing side-channel | **yes** | `timingSafeEqual` with an explicit length-oracle guard (burns a compare on length mismatch). `probe_timing_no_gross_length_oracle_on_wrong_token`: same-length vs diff-length wrong guesses show no gross timing oracle (sub-ms compare diff swamped by DB round-trip). |
| No operator override / IDOR (mother token is the only authorizer) | **yes** | Controller `RolesGuard` admits only `reception_admin`/`nanuna` to *submit*, but the service refuses without a valid bound mother token — no operator-role bypass (D-4). `mother_id` is resolved server-side from the custody row, never client input; token store is RLS default-deny (service-role only). Cross-child/cross-mother tokens refused. |

**6 of 7 controls verified; 1 (rate-limit/lockout) missing → SEC-1.**

## Residual Risk

- **SEC-1 (open, high):** until lockout lands, a short PIN is brute-forceable within/across TTL windows against the highest-sensitivity asset (a child). Blocks merge.
- The token model's non-brute-force properties (hash-at-rest, single-use, TTL, binding, neutral refusal, constant-time compare, in-transaction audit, idempotent transition) are all sound — the fix is additive (add lockout, optionally raise entropy) and does not require reworking the release logic.
- Token *issuance* is OOS-4 (mother app); this review covered validation/consumption only. Once issuance lands, re-confirm the issued PIN entropy against the SEC-1 fix.

## Decisions Log

- **2026-07-03 — Round 1 (loop_counter 1): findings-confirmed (RED).** SEC-1 (high, open) confirmed and reproduced: no rate-limit/lockout on failed release tokens, an explicitly-required threat-model control. Merge blocked. Emitting `advance(security→dev)` for the build engine to implement per-child/operator failed-attempt lockout (mirror identity `login_attempts`). All other 6 controls verified. Frontend PR #90 NOT merged (held until clean pass). Security probe suite committed to `feat/fe_us_child_release` as a regression asset. All seeded test data cleaned up. Did not modify product code (constraint: security never fixes).
