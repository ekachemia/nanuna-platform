---
story_id: us_mother_signup
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 5
sensitivity_confirmed: true
---

# Independent design review — Mother signup with email verification

Reviewed `tech.md` with fresh, adversarial eyes against `spec.md`, `context_pack.md`,
`context/business_logic.md` (§3, §4, §M, §M+2, §M+3), `context/service_mapping.md`, and
`context/service_documentations/identity.md`. No `ux.md` exists for this story — acceptable (the
spec's Flat Screens table carries the screen inventory; the design references the right screens by
name). The central scrutiny was the Supabase-Auth deviation from §M (splitting `USERS` into
`auth.users` + `public.users` and dropping `EMAIL_VERIFICATION_TOKENS`), the explicit
duplicate-email enumeration choice (D-2/Q-1), and AC/EDGE → Test Charter coverage.

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (signup → unverified account, audit) | yes — Proposed Approach §Signup + trigger; Invariants | yes — Happy path "Signup with a new, valid email…" | ok |
| AC-2 (verify activates) | yes — §Verify (`verifyOtp`), Invariants | yes — Happy path "Opening a valid, unexpired link…" | ok |
| AC-3 (login blocked until verified) | yes — established as Invariant; enforcement delegated to `us_mother_login` | referenced — Failure modes "Login attempt on an unconfirmed account is refused (invariant; full test owned by us_mother_login)" | ok (advisory F-1) |
| AC-4 (duplicate email explicit) | yes — pre-check + D-2 explicit mode | yes — Failure modes "Duplicate email (already registered)…" | ok |
| AC-5 (resend fresh token, invalidate prior) | yes — `auth.resend` rotates token | yes — Happy path "Resend on an unverified account…" | ok |
| AC-6 (password hashed, never logged) | yes — Supabase-managed hash; redaction Invariant | yes — Failure modes "Password never appears in logs or AUDIT_LOG…" | ok |
| EDGE-1 (concurrent same-email race) | yes — unique constraint on `public.users.email` | yes — Failure modes "Concurrent signups, same email … concurrency test with real parallel transactions" | ok (advisory F-2 — mechanism unstated) |
| EDGE-2 (expired link) | yes — 24h TTL, no state change | yes — Boundary "Expired (>24h) link ⇒ expired…" | ok |
| EDGE-3 (reused link, idempotent) | yes — `already_verified`, no re-write | yes — Boundary "Reused/already-used link ⇒ already_verified…" | ok |
| EDGE-4 (invalid/tampered token) | yes — `invalid`, nothing revealed | yes — Boundary "Invalid/tampered token ⇒ invalid…" | ok |
| EDGE-5 (case + whitespace normalization) | yes — Zod trim+lowercase; citext | yes — Boundary "Email normalization…" | ok (advisory F-3 — auth-side normalization unstated) |
| EDGE-6 (rate limiting abuse) | yes — Threat Model + Controls | yes — Failure modes "Resend / signup abuse ⇒ rate limiting…" | ok |

Every AC and EDGE is addressed in the design and has a corresponding Test Charter scenario. No
uncovered AC/EDGE. No spec Out-of-Scope item is violated (OOS-1..6 respected; verification-email
delivery internals correctly deferred to `us_email_verification`).

## Findings

### F-1 (advisory · traceability) — AC-3 enforcement and test both live in another story
AC-3 ("login is blocked until verified") is a real acceptance criterion of THIS story, but the
design establishes it only as an Invariant and delegates both the endpoint and the test to
`us_mother_login`. That is the correct service boundary (login does not exist here), and the charter
does reference it. The residual risk is that the invariant could be silently dropped if
`us_mother_login` reframes it.
**Suggested fix:** `tech.md` could add one assertion in this story's charter that an account with
`email_confirmed_at IS NULL` is created in the unusable state (i.e. the precondition AC-3 depends on
is verifiable here), leaving the refusal-of-session test to `us_mother_login`. Not blocking — the
boundary is sound. **Ref:** AC-3 / §4.

### F-2 (advisory · concurrency) — EDGE-1 guarantee mechanism is left implicit for the split-USERS model
EDGE-1 requires that concurrent same-email signups yield exactly one account at the DB, not via app
logic. In the §M single-`USERS` model this is a single unique constraint. Here `USERS` is split: the
unique constraint lives on `public.users.email`, which is populated by an `AFTER INSERT`
`SECURITY DEFINER` trigger on `auth.users`. The design does not state (a) whether `auth.users` email
uniqueness is independently enforced, or (b) that a unique-violation raised inside the trigger aborts
the originating `auth.users` insert (so no orphan unconfirmed `auth.users` row survives the losing
race). The behavior is plausible (a trigger error rolls back the statement), but it is the load-bearing
correctness claim of the entire deviation and is currently unstated. This is held to advisory (not
blocking) only because the charter includes a **real parallel-transaction** test for EDGE-1, which
would fail if the mechanism is wrong before any code merges.
**Suggested fix:** state explicitly in §Invariants/§Schema that the trigger's unique violation rolls
back the auth insert (no orphan `auth.users`), and assert in the EDGE-1 test that the loser leaves
**zero** residual `auth.users` rows, not just zero `public.users` rows. **Ref:** EDGE-1 / §M / D-4.

### F-3 (advisory · schema) — EDGE-5 normalization is enforced at the API boundary but not on the auth side
The Zod transform (`trim + lowercase`) normalizes email at `POST /v1/identity/signup`, and
`public.users.email` is `citext`. But `auth.users.email` is Supabase-owned; the verify/resend paths
match on Supabase's stored email. If any future entry path (or Supabase's own normalization) diverges
from trim+lowercase, EDGE-5 could break for the auth side while the citext side stays consistent.
**Suggested fix:** note that all email entry points (signup, resend) must apply the same Zod
normalization before calling Supabase, and add a test asserting `M@Example.com ` and `m@example.com`
resolve to the same `auth.users` row (not just the same `public.users` row). **Ref:** EDGE-5.

### F-4 (advisory · idempotency / service-doc consistency) — published events vs. Supabase auth hooks
`service_documentations/identity.md` lists `identity.user.signed_up` and
`identity.user.email_verified` as **events published** by this service. The design instead writes
`AUDIT_LOG` directly (signup inline; verification via a Supabase auth hook/webhook) and does not emit
those domain events. For v1 this is fine (no consumer — `us_email_verification` owns booking/receipt
emails, not the auth verification email per D-3), but the contract surface and the service doc now
disagree.
**Suggested fix:** reconcile the service doc — either mark those two events as deferred/not-emitted in
v1, or have the design emit them. Non-blocking. **Ref:** D-3 / identity.md "Events published".

### F-5 (advisory · threat-model / privacy) — enumeration choice (D-2/Q-1) correctly flagged, ensure it reaches Security
`sensitivity: true` is correct and the threat model names the enumeration vector from the explicit
duplicate-email message (D-2). The design defers the generic-message decision to the Security stage
(Q-1/RISK-1). Because `security-required` will be set on this pass, that hand-off is real. Flagging
here only so it is not lost: given downstream child/health data, the explicit-message tradeoff is a
genuine privacy exposure and the Security stage MUST close Q-1.
**Suggested fix:** none for `tech.md`; this is a tracking note. The Security stage owns the verdict.
**Ref:** AC-4 / D-2 / Q-1 / §M+2.

## Verdict

**pass** — the contract is sound and fully covered. Every AC (1–6) and every EDGE (1–6) is addressed
in the design and has a Test Charter scenario; no spec Out-of-Scope item is violated. The
Supabase-Auth deviation from §M is a deliberate, documented tradeoff (D-1/D-4, RISK-2) that improves
security by eliminating hand-rolled credential code, and it does not drop any existing table (this is
the first identity story — `EMAIL_VERIFICATION_TOKENS` was never created). The §M+3 golden races
(visit/custody/booking) do not apply to this story; the only relevant race, EDGE-1, is covered by a
real parallel-transaction test. Multi-tenancy (§3 spine: `public.users.id = auth.uid()`, RLS own-row,
role from JWT `app_metadata`, `audit_log` service-role-only) is correct for the story that mints the
tenant root. Migrations are ordered and reversible with sane defaults/nullability. `sensitivity: true`
is correctly set; the enumeration tradeoff is named and routed to Security. The five advisory findings
are improvements (explicitness of the split-USERS race guarantee, an AC-3 precondition smoke test,
auth-side normalization, service-doc event reconciliation, and a Security-stage tracking note) — none
blocks the advance. Advancing to dev.
