---
story_id: us_create_child_profile
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 3
sensitivity_confirmed: true
---

# Independent design review — Create a child profile

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (required fields succeed) | yes — §Proposed Approach (insert + audit one txn); `mother_id := auth.uid()` | yes — Happy path #1 (name+DOB only ⇒ row, audit, list) | ok |
| AC-2 (optional sensitive captured + redacted) | yes — §Summary, Invariants (stored raw, redacted in audit) | yes — Happy path #2 (all optional + photo, redacted `after`) | ok |
| AC-3 (owned/scoped to creating mother) | yes — guard + RLS `mother_id = auth.uid()` | yes — Failure modes (non-owner read denied) | ok |
| AC-4 (name + DOB required/validated) | yes — Zod DTO, `400` + field-error map, no row | yes — Boundary (blank name, future/old DOB ⇒ no row) | ok |
| AC-5 (mother may create multiple) | yes — Invariants (unbounded children, name non-unique) | yes — Happy path #3 (another row, same mother) | ok |
| EDGE-1 (future/implausible DOB) | yes — `isPlausibleDob` (not future, ≥ today−18y) | yes — Boundary (today passes, tomorrow/old rejected) | ok |
| EDGE-2 (two children same name) | yes — name not unique, D-3 | yes — Boundary (both created, disambiguated by id) | ok |
| EDGE-3 (photo upload fails) | yes — two-step, row still created | yes — Boundary (photo fails ⇒ row + audit still written) | ok |
| EDGE-4 (oversized free-text) | yes — 2000-char CHECK + Zod max | yes — Boundary (2000 passes, 2001 rejected, not truncated) | ok |
| EDGE-5 (no sensitive leak into audit) | yes — redaction utility, asserted | yes — Failure modes (redaction scan of `after` JSON) | ok |

All 5 ACs and all 5 EDGEs are addressed and covered. No out-of-scope EDGE is left uncovered.

## Findings

### F-1 (advisory · contract) — Self-service and operator create share the same route `POST /v1/profiles/children`
Both this story (self-service, `mother_id := auth.uid()`, body `motherId` ignored) and
`us_reception_manage_child` (operator, body `motherId` **required**) bind the same path. This story's
invariant ("`mother_id` always `auth.uid()`, never from the body") and that story's contract
(`CreateChildOnBehalfRequest` requires `motherId`) must be reconciled into one deterministic
dispatch rule (role-based branch on the same route, or two distinct routes). As written it is
implementable but the dispatch contract is implicit, risking a self-service caller's `motherId`
being honoured by the operator branch.
**Suggested fix:** tech.md should state the explicit dispatch rule — e.g. "a `mother` JWT always
forces `mother_id := auth.uid()` and ignores any body `motherId`; only a `reception_admin`/`admin`
JWT reads `motherId`." Ref: AC-1 / AC-3 vs us_reception_manage_child AC-1.

### F-2 (advisory · schema) — Storage RLS path-prefix check is asserted in app code but not pinned to a column/format
The design validates a supplied `photo_url` "is a path under the caller's own prefix," and the
Storage bucket RLS scopes objects to the `auth.uid()` prefix — good. But the exact `photo_url`
path format (e.g. `<mother_id>/<child_id|uuid>.<ext>`) is not specified, so the app-side prefix
check and the Storage RLS policy could diverge. A child has no id at upload time (upload precedes
row create), so the path cannot embed `child_id`.
**Suggested fix:** state the canonical object-key format and confirm the app prefix check and the
Storage RLS `name LIKE auth.uid() || '/%'` policy use the same boundary. Ref: §Threat Model
(photo pointer vector) / AC-2.

### F-3 (advisory · domain) — §4 lists `special_needs` as sensitive; design (following the spec) does not redact it
Domain §4 says "Allergies/medical notes, **special needs**, and photos are sensitive personal
data," while §M marks only `allergies`/`medical_notes`/`photo_url` `(sensitive)`. The spec (AC-2)
and this design redact only the three §M-marked fields, leaving `special_needs` un-redacted in the
audit `after`. The design is faithful to the spec, so this is not a defect against the contract,
but the §4↔§M inconsistency should be resolved upstream so a real allergy-adjacent special-need
note is not logged raw.
**Suggested fix:** flag the §4/§M discrepancy to the BA/domain owner; if §4 governs, add
`special_needs` to the redacted set. Non-blocking (matches the locked spec). Ref: §M+2 / spec AC-2.

## Verdict
**pass** — All 5 ACs and 5 EDGEs are addressed in the design and covered by Test Charter scenarios.
The typed contract is complete and well-typed; `mother_id` is session-derived (no IDOR); sensitive
fields are redacted in the audit with an explicit redaction-scan test; the photo is path-only in a
private bucket served via signed URLs. The "no §M+3 golden race" claim is **correct** — create
contends no unique/sequence/shared resource (name is intentionally non-unique per EDGE-2, children
are unbounded per AC-5), so the absence of a parallel-transaction race test is a justified deliberate
omission, not a gap. Multi-tenancy is enforced twice (guard + RLS). `sensitivity: true` is correct —
child health PII + photo upload. Advancing to dev with 3 advisory notes.
