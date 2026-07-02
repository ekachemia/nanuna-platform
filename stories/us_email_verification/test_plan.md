---
story_id: us_email_verification
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Send account verification email [layer=be]

This story is a **thin recorder**, not a sender (tech.md D-1): Supabase Auth sends the verification
email via Resend SMTP; the `notifications` module records a `NOTIFICATIONS` ledger row + `AUDIT_LOG`
entry, driven by the signed **Supabase Auth Send-Email webhook** (`POST /v1/notifications/auth-webhook`).
Priority controls: signature verified before any write; DB-enforced idempotent dedupe (`ON CONFLICT`);
token/link never stored (§M+2); service-role-only RLS on the ledger.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 signup webhook ⇒ one email_verification row | spec.md | `auth-webhook-recorder.test.ts:ac1_ac2_creates one NOTIFICATIONS row status=sent` | integration | ✓ passing |
| AC-2 success ⇒ status=sent + sent_at + redacted audit | spec.md | `auth-webhook-recorder.test.ts:ac1_ac2_...` + `:ac2_the audit entry ... contain NO token` | integration | ✓ passing |
| AC-3 failure ⇒ status=failed, not dangling, account unverified | spec.md | `auth-webhook-recorder.test.ts:ac3_a failing post-insert step drives status=failed` | integration | ✓ passing |
| AC-4 idempotent redelivery ⇒ no duplicate | spec.md | `auth-webhook-recorder.test.ts:ac4_...same user_id+sent_at twice ⇒ one row` | integration | ✓ passing |
| AC-5 resend ⇒ fresh historical row | spec.md | `auth-webhook-recorder.test.ts:ac5_a new sent_at ⇒ a NEW row` + `:ac5_distinct sends NOT collapsed` | integration | ✓ passing |
| EDGE-1 provider timeout → failed, no dup sent on retry | spec.md | `auth-webhook-recorder.test.ts:ac3_...` (in-scope failure = DB/recorder write error, per tech.md scoping) | integration | ✓ passing |
| EDGE-2 hard bounce / invalid recipient | spec.md | (out of scope for recorder — tech.md: provider bounces deferred to Q-2 delivery-webhook story) | — | ⚠ deferred (spec/tech scoped OOS) |
| EDGE-3 concurrent duplicate processing ⇒ exactly one sent row | spec.md | `auth-webhook-dedupe-race.test.ts:edge3_N parallel webhooks ⇒ one row + one sent audit` | concurrency | ✓ passing |
| EDGE-4 token consumed before delayed dup ⇒ no special action | spec.md | `auth-webhook-recorder.test.ts:ac4_...` (de-duped record only; no identity mutation asserted in ac3_) | integration | ✓ passing (covered by dedupe + no-identity-mutation assertions) |
| SEC signature verified BEFORE any write (reject unsigned/bad-sig, no row) | tech.md Test Charter | `auth-webhook-controller-signature.test.ts:security_*` (5 reject + 2 accept) **[added]** | integration | ✓ passing |
| SEC signature pure-function correctness | tech.md Test Charter | `webhook-dto.test.ts:verifyWebhookSignature (forgery/replay control)` (6 cases) | unit | ✓ passing |
| SEC token/link never stored (§M+2 redaction) | tech.md Test Charter | `auth-webhook-recorder.test.ts:ac2_...NO token/link` + `webhook-dto.test.ts:carries NO token field` | integration+unit | ✓ passing |
| SEC service-role-only RLS (mother/operator cannot read or forge) | tech.md threat model | `notifications-rls.test.ts:forbidden_* (3) + service-role MAY read (1)` | integration | ✓ passing |
| INV to_email normalized (trim + lowercase) | tech.md invariants | `auth-webhook-recorder.test.ts:invariant_normalizes...` + `webhook-dto.test.ts:normalizes email` | integration+unit | ✓ passing |
| INV forward-only status; no re-insert on retry | tech.md invariants | `auth-webhook-recorder.test.ts:ac3_...` (queued→failed sweep, sent_at stays null) | integration | ✓ passing |
| DTO contract validation (uuid/email/enum/datetime) | tech.md contract | `webhook-dto.test.ts:AuthEmailWebhookPayload (5 reject/parse cases)` | unit | ✓ passing |
| SCOPE non-signup action_type ⇒ nothing recorded (v1 scope) | tech.md | `auth-webhook-recorder.test.ts:ignored_non-signup ... records nothing` | integration | ✓ passing |

## Gap Analysis

- **Filled (added by verify):** `auth-webhook-controller-signature.test.ts` — the build's existing
  suite proved `verifyWebhookSignature()` correct as a pure function, but no test proved the
  **controller** enforces "verify before write." The Test Charter security control is explicitly
  *"missing/invalid signature is rejected (401/403) and writes NOTHING."* The added test instantiates
  `NotificationsController` against the live DB and asserts: missing sig, wrong-secret sig, tampered
  body, missing rawBody, and unset-secret all throw `ForbiddenException` (403) with **ZERO** rows
  written for that dedupe_key; plus two positive cases (valid hex-HMAC + valid Standard-Webhooks sig)
  that record exactly one row — proving the rejection assertions are not vacuous (the same payload
  WOULD write a row if the gate were bypassed).
- **EDGE-2 (hard bounce):** legitimately out of scope for this recorder per tech.md — the module never
  calls Resend and never observes provider bounces; true bounce/delivery state is deferred to a future
  Supabase/Resend delivery-webhook story (Q-2). Not an uncovered AC (EDGE only, spec-marked as
  provider-side, tech-scoped OOS).

## Code Review

Reviewed the PR #60 diff against tech.md (contract) and spec.md (ACs).

| Finding | Severity | Notes |
|---|---|---|
| Signature verified over the **raw** request bytes before any write; default-deny on missing secret/sig/rawBody; timing-safe compares (`timingSafeEqual`, length-oracle guard) | advisory (positive) | Matches threat model + Standard-Webhooks scheme. Correct. |
| `dedupe_key = email_verification:<user_id>:<sent_at>` with UNIQUE index + `ON CONFLICT DO NOTHING`; DB-enforced, not app-level | advisory (positive) | Matches D-2 exactly; race-safe. |
| Mark-sent + audit in ONE transaction; on failure the pre-committed `queued` row is swept to `failed` via a separate statement (survives the rolled-back tx) | advisory (positive) | Correct AC-3/EDGE-1 handling; no dangling row; sweep failure is logged, original error rethrown. |
| Token/link never accepted, stored, or logged; Zod strips unknown keys (`token` dropped); audit `after` carries only status/kind/recipient/sentAt | advisory (positive) | §M+2 / D-1 honored. |
| RLS enabled with no client policies (service-role only); FK `mother_id → users` ON DELETE RESTRICT | advisory (positive) | Matches migration plan; ledger is server-only. |
| Recipient is producer-authoritative from the signed webhook (no client-supplied recipient) | advisory (positive) | Matches invariant; signature is the auth boundary (no JWT guard, correct for a Supabase caller). |

**Blocking findings: none.** Contract conformance, correctness, concurrency fidelity, and security
smells all clear. The only coverage weakness (controller-level signature gate) was closed by adding a
test, not by changing product code.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass | 0 | Baseline after `git merge origin/main` (additive schema-barrel conflict resolved as union). 32 files / 262 tests green. Typecheck clean. |
| 2 | 2026-07-02 | pass | 0 | After adding `auth-webhook-controller-signature.test.ts` (7 tests). 33 files / 269 tests green. Typecheck clean. `DB_POOL_MAX=8`. |

## Failure Log

(none)

## Coverage Summary

- ACs covered: **5/5** passing (AC-1..AC-5). Acceptance-coverage gate: **PASS**.
- EDGEs covered: **3/4** passing (EDGE-1, EDGE-3, EDGE-4); EDGE-2 deferred (provider-side bounce,
  tech-scoped OOS — not a gate failure).
- Security controls: signature-before-write (controller + unit), token redaction, service-role RLS —
  all passing.
- Concurrency: dedupe golden race (real parallel transactions) passing.
- Code review: 0 blocking, 6 advisory (all positive).
- Total: 33 test files / 269 tests passing.

## Routing Decision

Spec §"Flat Screens" declares this an event-driven `side: system` story with **no interactive UI**
(the only surfaces are the Supabase/Resend-rendered email and an internal status indicator — neither
is an app-owned interactive screen). Therefore **there is no fe lane**. On green: merge PR #60 and
`advance{from:test,to:done}` (sensitivity:false ⇒ no security stage). No be→fe handoff.
