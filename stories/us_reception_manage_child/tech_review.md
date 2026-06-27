---
story_id: us_reception_manage_child
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: true
---

# Independent design review — Reception manages a child profile at the desk

> Re-review after the F-1 (archive-while-in-care TOCTOU) amendment, which this story inherits from
> `us_edit_child_profile`. The prior verdict was **block** (inherited race); this pass verifies the
> inherited fix and re-checks all seven dimensions.

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (reception creates on behalf, mother_id = target) | yes — explicit validated `motherId`, server-set | yes — Happy path #1 (mother_id = target, actor = operator) | ok |
| AC-2 (reception edits, audited as operator) | yes — reuse edit handler, actor = operator | yes — Happy path #2 (before/after, actor = operator, redacted) | ok |
| AC-3 (fields/optionality/sensitivity match self-service) | yes — reuse DTOs/validation/redaction verbatim | yes — Boundary (parity check) | ok |
| AC-4 (only operator roles cross-mother) | yes — `RolesGuard` admits reception_admin/admin only | yes — Failure mode (mother/nanuna ⇒ 403) | ok |
| AC-5 (archive on behalf follows soft-delete rules) | **yes — reuses the corrected `us_edit_child_profile` D-5 archive guard (`children` `FOR UPDATE` + in-care assert), serialized against check-in (`us_child_checkin_assign`)** | yes — "Operator archive ∥ check-in parallel race (MANDATORY, non-skippable)", both interleavings | **ok — inherited race closed** |
| EDGE-1 (wrong mother selected) | yes — explicit confirmed `motherId`, validated role='mother'; re-parent deferred Q-1 | yes — Boundary (motherId resolves to role='mother') | ok |
| EDGE-2 (target mother account missing) | yes — `mother_not_found`, no row; account via identity | yes — Failure mode (no USERS row ⇒ no child) | ok |
| EDGE-3 (concurrent reception+mother edits) | yes — last-write-wins + dual-actor audit (D-5) | yes — Failure mode (two sequential edits, distinct actors) | ok |
| EDGE-4 (operator attribution not spoofable) | yes — actor = `auth.uid()`, no `actorId` field exists | yes — Failure mode (actorId ignored) | ok |
| EDGE-5 (nanuna attempting to manage) | yes — guard denies nanuna (reader, not writer) | yes — Failure mode (nanuna ⇒ 403) | ok |

## F-1 verification — inherited archive-while-in-care race (was blocking)

The inherited fix is **correct and reused without weakening it**. Confirmed:

- **Corrected guard reused verbatim (D-6, Summary, Invariants).** The desk archive uses the
  `us_edit_child_profile` D-5 archive transaction unchanged: `SELECT ... FROM public.children WHERE
  id=:child FOR UPDATE` → assert no open `in_care` CUSTODY_RECORD under the lock → set `archived_at`.
  No drift from the canonical fix; this story adds no new archive logic of its own.
- **Same shared `children` lock as check-in.** Because the guard is the corrected one, the desk archive
  contends on the same `public.children` row that `us_child_checkin_assign` locks `FOR UPDATE`
  (step 1 / D-6 there), so the two operations genuinely serialize — exactly one of archive / check-in
  wins; a child is never both `archived` and `in_care`.
- **Desk-path mandatory test present.** Test Charter Failure modes contains a non-skippable, real-
  parallel-transaction "Operator archive ∥ check-in" test covering both interleavings (check-in wins →
  archive refused `child_in_care`; archive wins → check-in returns `child_archived`). The design
  correctly notes the desk is the **most likely** race site (operator archive racing a check-in during
  arrival), so exercising it here is well-placed rather than redundant.
- **Cross-story dependency registered.** DEP-3 / D-6 record that the serialization holds only when both
  the archive guard and the cooperating check-in `children` `FOR UPDATE` ship together (build-order
  item, inherited from `us_edit_child_profile` DEP-4).

The race is defeated by the same shared-row-lock mechanism verified in `us_edit_child_profile`, reused
intact here. Not a re-description — a genuine serialization.

## Findings

### F-2 (advisory · threat-model) — Service-role bypass removes RLS for the operator path; correctness rests on one guard
Unchanged from the prior review and still advisory. D-3 runs operator endpoints under the service-role
connection, deliberately bypassing the `mother_id = auth.uid()` RLS that backstops self-service. The
design acknowledges this (RISK-2), but there is no defence-in-depth left for cross-mother writes: a
single `RolesGuard` bug, or any path reaching the service-role client without the guard, exposes/writes
every mother's child health data.
**Suggested fix:** narrow the blast radius — set a per-request Postgres GUC/RLS context for the
confirmed `motherId` and keep an RLS policy scoping operator writes to *that* mother, rather than a
blanket bypass; ensure the service-role client is unreachable from any non-guarded route by
construction. The Security stage must exercise the role gate directly (story is `sensitivity: true`).
**Ref:** §Threat Model (service-role over-reach) / RISK-2 / §3.

### F-3 (advisory · contract) — Shared route `POST /v1/profiles/children` needs an explicit dispatch rule
Still advisory. Both this story (operator, `motherId` **required**) and `us_create_child_profile`
(self-service, `mother_id := auth.uid()`) bind the same path; the contract relies on role-based
branching without stating the deterministic rule. A `mother` JWT supplying `motherId` must be
guaranteed to hit the self-service branch.
**Suggested fix:** state the exact dispatch in tech.md — role from JWT selects the branch; a
non-operator role always forces `mother_id := auth.uid()` and ignores any body `motherId`; only
operator roles read `motherId` and engage the service-role path. Mirror in `us_create_child_profile`.
**Ref:** AC-1 / AC-4 / us_create_child_profile F-1.

### F-4 (advisory · contract) — Pin the HTTP status for `mother_not_found`
Still advisory. `OperatorErrorResponse` enumerates `mother_not_found`; the prose returns it as `409`
but the interface gives no status field. The build engine needs the exact status to wire the FE error
branch, and the path must write **no** `CHILDREN` row and **no** audit on that failure.
**Suggested fix:** pin the status (`409` or `422`) and confirm no partial write/audit. **Ref:** EDGE-2
/ OOS-3.

## Seven-dimension re-check (for newly introduced defects)
1. **AC/EDGE traceability** — all AC-1..5 and EDGE-1..5 addressed and tested; AC-5 now covered by the
   mandatory desk-path parallel test. No gap.
2. **Contract completeness** — `CreateChildOnBehalfRequest` adds the required confirmed `motherId`;
   audit actor is `auth.uid()` with no `actorId` body field; `OperatorErrorResponse` enumerates the
   error statuses (status code to be pinned — F-4). No blocking gap.
3. **Concurrency vs golden races** — archive ∥ check-in now serialized via the inherited shared lock;
   the cross-actor edit correctly remains last-write-wins (no §M+3 contended resource). No new race.
4. **Threat model** — `sensitivity: true` confirmed; this is the broadest-exposure of the three
   (cross-mother health PII under a service-role bypass). Redaction intact on all desk audits and
   test-asserted; audit-actor spoofing closed (no `actorId` field). The race vector lists the inherited
   cooperating-lock mitigation correctly.
5. **Schema & migration safety** — no new DDL; reuses `us_create_child_profile` /
   `us_edit_child_profile` schema and the existing service-role RLS bypass. No destructive change.
6. **Multi-tenancy** — the operator path deliberately bypasses RLS but server-sets `mother_id` from a
   validated, confirmed target and re-checks `role='mother'`; the guard is the boundary (F-2 advises
   defence-in-depth). No tenancy break in the design as written.
7. **Idempotency** — re-archive idempotent (inherited); no external/webhook calls here.

No new blocking issue introduced by the amendment.

## Verdict
**pass** — 0 blocking, 3 advisory. The previously blocking F-1 — inherited from
`us_edit_child_profile`'s archive-while-in-care guard — is **genuinely closed**: this story reuses the
corrected D-5 guard verbatim, so the desk archive contends on the same `public.children` `FOR UPDATE`
row that the check-in path (`us_child_checkin_assign`) locks, and the mandatory desk-path parallel test
covers both interleavings. A child can never be both `archived` and `in_care`, even at the desk where
the race is most likely. The operator/attribution design remains strong: un-spoofable session-actor
audit (EDGE-4), explicit validated `motherId` target (EDGE-1), correct role gate (AC-4/EDGE-5), and
field/sensitivity parity preventing drift (AC-3). `sensitivity: true` is confirmed and is the most
important of the three — the Security stage must exercise the service-role role gate directly (F-2).
The three remaining findings (service-role defence-in-depth, shared-route dispatch rule, `mother_not_found`
status) are advisory. Advancing to dev.
