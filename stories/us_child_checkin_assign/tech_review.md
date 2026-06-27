---
story_id: us_child_checkin_assign
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Check-in & assign a Nanuna (ratio-capped)

Re-review of the amended design (added `children FOR UPDATE` + `archived_at IS NULL` assertion to
serialize check-in against the profile-archive path; previously PASSED).

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (in_care custody row on the mother's open visit + audit) | yes — §Check-in transaction steps 4–5; Invariants | yes — Happy path "child whose mother has one open visit ⇒ in_care row, check_in_at, visit_id, audit" | ok |
| AC-2 (auto-assign from under-capacity pool + audit) | yes — §Check-in step 3 (D-4 tie-break); D-1 | yes — Happy path + Boundary "auto-assign skips at-cap, selects next under-cap" | ok |
| AC-3 (assignment past ratio cap blocked, no row) | yes — §Check-in step 3 (advisory lock + count + conditional insert) | yes — EDGE-1 ratio-cap race (mandatory parallel); EDGE-4 no caregiver ⇒ ratio_cap_reached, no row | ok |
| AC-4 (child already in care cannot be re-checked-in) | yes — §Check-in step 2 (partial unique index) | yes — EDGE-2 double check-in (mandatory parallel) ⇒ loser already_in_care | ok |
| AC-5 (each child its own custody record, same visit) | yes — §Multiple children (per-child txn/result array) | yes — Happy path "two children ⇒ two independent rows"; Boundary partial-block array | ok |
| AC-6 (assigned Nanuna reads child safety data, scoped) | yes — §AC-6 sensitive-data read (RLS scoped to live assignment) | yes — Happy path "assigned Nanuna reads allergies/medical_notes/special_needs/preferences" | ok |
| EDGE-1 (ratio-cap concurrency race, §M+3.6) | yes — advisory lock per Nanuna | yes — MANDATORY non-skippable parallel-transaction test | ok |
| EDGE-2 (concurrent double check-in, §M+3.3) | yes — partial unique index | yes — MANDATORY non-skippable parallel-transaction test | ok |
| EDGE-3 (no open visit) | yes — §Open-visit resolution (abort 409 no_open_visit before any write) | yes — failure: open-visit resolution before any write | ok |
| EDGE-4 (no caregiver available) | yes — §Check-in step 3 (no under-cap candidate ⇒ rollback, 409) | yes — EDGE-4 no caregiver, no orphaned in_care row | ok |

All ACs (1–6) and EDGEs (1–4) addressed and covered. The amendment additionally adds an
archived-child rejection path and an archive ∥ check-in parallel-transaction test (verified below).

## Findings

### Amendment verified — `children FOR UPDATE` + not-archived assertion is correct and non-regressive
The new step 1 (§Check-in transaction; Invariants lines ~132–139; D-6) replaces the previously-unlocked
CHILDREN read with `SELECT id, mother_id, allergies, medical_notes, special_needs, preferences,
archived_at FROM public.children WHERE id = :child FOR UPDATE`, asserting `archived_at IS NULL` before
insert (→ `409 child_archived` otherwise). Verified:
- **Present** in the approach (step 1), Invariants, the contract (`child_archived` result), the threat
  model, and D-6, reusing the same row that resolves `mother_id` and AC-6 sensitive data (no separate
  unlocked read).
- **Does not break the ratio-cap advisory lock.** The design states explicitly (step 3; Invariants;
  D-6) the `children` `FOR UPDATE` is *in addition to* `pg_advisory_xact_lock(nanuna_id)`; the two
  guard different invariants and both still apply. Acquisition order is consistent (children row first,
  then advisory lock), and the archive path takes only the children lock — no lock-ordering inversion
  / new deadlock surface between two check-ins or between check-in and archive.
- **Does not break the custody partial-unique index (EDGE-2).** The partial UNIQUE on
  `(child_id) WHERE status='in_care'` is unchanged; the new children lock is strictly additive — two
  concurrent same-child check-ins now also serialize on the children row, then still hit the unique
  violation / see the committed row, resolving to `already_in_care`. EDGE-2 coverage intact and, if
  anything, strengthened.
- **Archive ∥ check-in test referenced.** Test Charter "Archive ∥ check-in parallel-transaction race
  (MANDATORY, non-skippable)" runs real parallel transactions for both interleavings and asserts
  exactly one wins — the child is never left both `archived_at` set and holding an `in_care` row — and
  the Integration table lists the `us_edit_child_profile` / `us_reception_manage_child` archive path as
  a real parallel-transaction dependency. This closes the cross-story archive-while-in-care TOCTOU race
  (`us_edit_child_profile` F-1) from the check-in side.

### F-1 (advisory · cross-story build coordination) — Both halves of the children lock must land together
The archive ∥ check-in serialization only holds if the archive path takes `FOR UPDATE` on the **same**
`public.children` row *before* it sets `archived_at` and checks for an open `in_care` record. The
design records this as DEP-4 with a build-order note ("land both guards together"), which is correct.
Flag for build sequencing: if only the check-in half ships, an in-flight archive that does not take the
children lock could still race. Not blocking for this story's contract (its own side is correct), but
verify/build must enforce the joint landing. **Ref:** DEP-4 / D-6 / `us_edit_child_profile` F-1

### F-2 (advisory · concurrency detail) — Advisory-lock key hashing must be identical everywhere
RISK-2 maps `nanuna_id` (uuid) to the bigint `pg_advisory_xact_lock` key via
`hashtextextended(nanuna_id::text, 0)`. The cap guarantee depends on *every* assignment path hashing
identically (same function, seed, and text cast incl. case) so a given Nanuna always maps to one lock
key. Documented for build; confirm a single shared helper is used. Not blocking. **Ref:** RISK-2

## Verdict
pass — 0 blocking findings, 2 advisory. The amendment is verified correct: the check-in transaction
now takes `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` and asserts `archived_at IS NULL`
before inserting, serializing check-in against the archive path on the shared `children` row without
breaking the ratio-cap advisory lock (additive, consistent ordering, no new deadlock) or the
custody-integrity partial-unique index (strictly stronger for EDGE-2). Both golden races (§M+3.3
custody integrity via partial UNIQUE; §M+3.6 ratio cap via advisory lock + count + conditional insert)
plus the new archive ∥ check-in race carry mandatory non-skippable real parallel-transaction tests.
All ACs/EDGEs covered; `sensitivity: true` is correct (child health data, custody chain, IDOR vectors).
No regression and no new blocking issue. Advancing to dev.
