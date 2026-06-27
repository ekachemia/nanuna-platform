---
story_id: us_edit_child_profile
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Edit or archive a child profile

> Re-review after the F-1 (archive-while-in-care TOCTOU) amendment. The prior verdict was **block**;
> this pass verifies the fix and re-checks all seven dimensions for any newly introduced defect.

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (editing any field updates) | yes — PATCH, create validation rules, owner-scoped | yes — Happy path #1 + Boundary (invalid merged ⇒ no write) | ok |
| AC-2 (sensitive edits audited before/after, redacted) | yes — field diff, before/after limited to changed fields, redacted | yes — Happy path #2 + Failure mode (redaction scan) | ok |
| AC-3 (archive = soft-delete preserves history) | yes — `archived_at` set, row never deleted | yes — Happy path #3 (history refs still resolve) | ok |
| AC-4 (archived hidden from normal views) | yes — `archived_at IS NULL` partial index filter | yes — Boundary (absent from active list, retrievable for history) | ok |
| AC-5 (archive blocked while in care) | **yes — archive `SELECT ... FOR UPDATE` on `children` + in-care `EXISTS` under the lock; check-in (`us_child_checkin_assign`) takes `FOR UPDATE` on the same row → genuinely serialized** | yes — Failure mode "Archive ∥ check-in parallel race (MANDATORY, non-skippable)", both interleavings | **ok — race closed** |
| EDGE-1 (editing another mother's child) | yes — owner scope, no leakage, `403`/`404` | yes — Failure mode (denied, nothing revealed) | ok |
| EDGE-2 (re-archive idempotency) | yes — `archived_at IS NOT NULL` ⇒ no-op | yes — Boundary (`already_archived`, no 2nd write/audit) | ok |
| EDGE-3 (non-sensitive edit still audited) | yes — every field-change writes `child.updated` | yes — Boundary (preferences-only ⇒ audit) | ok |
| EDGE-4 (clearing a sensitive field) | yes — `nullable` PATCH, before/after markers, audited | yes — Boundary (blank allergies ⇒ audited change) | ok |
| EDGE-5 (restore archived) | yes — explicitly out of v1 (Q-2/D-4) | n/a — deferred (spec defers) | ok |

## F-1 verification — archive-while-in-care race (was blocking)

The amendment is **correct and closes the race for real**, not just in prose. Confirmed against all
three cooperating designs:

- **Archive transaction (this story, Proposed Approach steps 1–4 / D-5).** One transaction:
  `SELECT ... FROM public.children WHERE id=:child AND mother_id=auth.uid() FOR UPDATE` → assert no
  open `in_care` CUSTODY_RECORD under the lock → set `archived_at`. The in-care `EXISTS` read now runs
  **under** the row lock.
- **Cooperating check-in (`us_child_checkin_assign`, step 1 / D-6).** Its CHILDREN read is now
  `SELECT ... FROM public.children WHERE id=:child FOR UPDATE`, asserting `archived_at IS NULL` and
  rejecting an archived child with `409 child_archived` before inserting the custody row. This is the
  **same** `children` row the archive path locks.
- **Why the race is defeated.** Both writers now contend on the *same* `public.children` row lock
  before their respective assertions. Whichever acquires it first commits its decision; the other then
  observes the committed state (an `in_care` record → archive refused; or `archived_at` set → check-in
  rejected). The earlier defect — locking `children` in archive alone, which could not serialize a
  check-in that only inserts into `custody_records` — is explicitly named and corrected in NFR-2 and
  D-5. The design no longer claims a single-side lock suffices; the guarantee is stated to hold **only**
  because both sides take the same lock (NFR-2, DEP-4).
- **Mandatory test present.** Test Charter Failure modes now contains a non-skippable, real-parallel-
  transaction "Archive ∥ check-in" test covering **both** interleavings and asserting exactly one wins
  and the child is never both `archived_at`-set and holding an `in_care` row. The cross-story dependency
  is registered (DEP-4) and the matching test is charted on the check-in side too.

This is the "DB constraints + targeted row locks" approach applied correctly. The cooperating-lock
contract is a genuine serialization, not a re-description of the old check-then-act.

## Findings

### F-2 (advisory · concurrency) — Last-write-wins between mother and reception edits silently drops a concurrent edit
Unchanged from the prior review and still advisory. D-3 chooses last-write-wins for the edit path and
defers optimistic concurrency to `us_reception_manage_child` Q-2. For a safety field
(allergies/medical notes) a reception edit silently overwriting a mother's just-saved update loses
safety-relevant data with only the audit trail as evidence. Acceptable for v1 (spec/EDGE-3/D-3 accept
last-write-wins); the §M+2 before/after on the overwriting edit captures the replaced value, so the
lost edit is recoverable from the trail.
**Suggested fix:** confirm the before/after on the overwriting edit always records the value it
replaced; note the optimistic-concurrency follow-up. **Ref:** EDGE-3 / D-3 / §M+2.

### F-3 (advisory · schema) — In-care check degrades to a silent pass if `custody_records` is absent (RISK-2)
Still advisory. If childcare's `custody_records` has not shipped, the `EXISTS` check returns false and
archive proceeds — turning the AC-5 safety block into a no-op in an environment where childcare is not
yet deployed. RISK-2 now goes further than before: it explicitly states the serialization guarantee
(D-5) requires **both** the table and the check-in side's `children` `FOR UPDATE`, and that a deployed
`custody_records` without the cooperating lock would still leave the window — a correct, honest
build-order note. A silent-pass on a safety guard remains a foot-gun.
**Suggested fix:** make the dependency fail-safe — disable/feature-flag the archive endpoint when
`custody_records` (and the cooperating check-in lock) are not present, rather than silently allowing
archive. **Ref:** AC-5 / DEP-2 / DEP-4 / RISK-2.

## Seven-dimension re-check (for newly introduced defects)
1. **AC/EDGE traceability** — all AC-1..5 and EDGE-1..5 addressed and (where in scope) tested; AC-5 now
   covered by the mandatory parallel test. No gap.
2. **Contract completeness** — `ArchiveChildResponse` carries `archived | already_archived |
   child_in_care`; the check-in side adds `child_archived`. Fields and required-ness intact. No gap.
3. **Concurrency vs golden races** — the one real hazard (archive ∥ check-in) is now genuinely
   serialized; the "no §M+3 race for the *edit* path" claim remains correct (single owned-row LWW). No
   new race introduced by the lock (the `children` `FOR UPDATE` is a short, single-row lock).
4. **Threat model** — `sensitivity: true` confirmed (child health PII + photo). Redaction of
   `allergies`/`medical_notes`/`photo_url` in `child.updated` before/after is intact and test-asserted.
   The race vector now lists the cooperating-lock mitigation correctly.
5. **Schema & migration safety** — no new DDL; reuses `archived_at` + partial index from
   `us_create_child_profile`. No destructive change.
6. **Multi-tenancy** — owner scoping (`mother_id = auth.uid()` + RLS) on every edit/archive path; the
   archive lock query is itself owner-scoped. No gap.
7. **Idempotency** — re-archive is idempotent; the cross-service event is in-process. No gap.

No new blocking issue introduced by the amendment.

## Verdict
**pass** — 0 blocking, 2 advisory. The previously blocking F-1 archive-while-in-care TOCTOU race is
**genuinely closed**: archive and check-in now contend on the same `public.children` `FOR UPDATE` row
lock (the archive in-care `EXISTS` and the check-in `archived_at IS NULL` assertions both run under it),
backed by a mandatory real-parallel-transaction test on both sides — a child can never be both
`archived` and `in_care`. The typed contract, soft-delete model, redacted before/after audit, idempotent
re-archive, and owner-scoped tenancy remain sound. `sensitivity: true` is confirmed correct. The two
remaining findings (last-write-wins on safety fields; silent-pass if `custody_records` absent) are
advisory and may be addressed later. Advancing to dev.
