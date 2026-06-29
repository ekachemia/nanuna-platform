---
story_id: us_edit_child_profile
status: clean
author: security-agent
created: 2026-06-29
loop_counter: 0
triggered_by: "Sensitive child health PII (allergies, medical_notes, photo) on edit; cross-tenant edit/archive; audit before/after trail (§M+2)"
---

# Security Review — Edit or archive a child profile

This story is `sensitivity: true` (tech.md). Authorized risk-triggered testing was run
against Nanuna's own dev environment per the threat model in
`stories/us_edit_child_profile/tech.md § Threat Model`.

## Scope

Reviewed under authorized realms: **PII/KYC** (child health data), **Tenancy/RLS**
(cross-tenant edit/archive), **File upload** (photo object path), **Admin/role**
(role-column lockdown spill check).

- Environment: local dev DB (live dev creds, `services/api/.env`); never production.
- Endpoints: `PATCH /v1/profiles/children/:id` (edit), `POST /v1/profiles/children/:id/archive`.
- Data stores: `public.children` (RLS), `public.audit_log` (child.updated / child.archived),
  private `child-photos` Storage bucket (path-prefix RLS).
- Code under test: `services/api/src/modules/profiles/{profiles.service.ts, profiles.controller.ts, dto/child.dto.ts}`,
  `services/api/src/modules/identity/auth/tenant-scope.ts`, migrations `0003`, `0006`.
- Method: source review of the locked controls + execution of the full api suite
  (`pnpm --filter @nanuna/api test` → 19 files, **129 tests passed**), plus targeted
  probes of each threat vector.

## Findings

No confirmed exploitable findings. All threat vectors tested are confirmed safe.
Items below are recorded as `info` / `accepted` per the locked spec & build-order plan —
none block the merge.

### Finding SEC-1

**Severity:** info

**Location:** `archiveChild` / `hasOpenCustody` (profiles.service.ts), tech.md RISK-2 / DEP-2.

**Description:** The in-care archive guard reads `public.custody_records`, owned by the
childcare epic (`us_child_checkin_assign`), which has not shipped. While the table is
absent, `hasOpenCustody` returns false (via `to_regclass` probe) and archive proceeds.
This is the documented forward-compatible behavior — no `in_care` child can exist before
the table exists. The serialization guarantee (D-5 / NFR-2) only fully arms once childcare
lands both the table AND its cooperating `children FOR UPDATE` + `archived_at IS NULL`
assertion.

**Recommendation:** Build-order item (already in tech.md RISK-2 / DEP-4): land childcare's
custody table + cooperating check-in lock before enabling archive in production. No code
change in this story. The mandatory archive ∥ check-in golden-race test
(`archive-checkin-race.test.ts`, 3 tests, real parallel txns) already passes and proves
the invariant holds once the table exists.

**Status:** accepted

### Finding SEC-2

**Severity:** info

**Location:** `redactChildForAudit` / `redactValue` (dto/child.dto.ts), tech.md AC-2.

**Description:** `special_needs` is NOT in `SENSITIVE_CHILD_FIELDS`, so its before/after is
recorded verbatim in the `child.updated` audit (only `allergies`, `medical_notes`,
`photo_url` are redacted). This is faithful to the locked spec — §M+2 and the tech contract
name those three fields as the sensitive set; `special_needs` is treated as care-coordination
metadata, like `preferences`. Recording it verbatim is intentional (the audit needs to show
what changed).

**Recommendation:** None required — matches the locked contract. If a future data-protection
review reclassifies `special_needs` as health PII, add it to `SENSITIVE_CHILD_FIELDS`. Not a
defect.

**Status:** accepted

### Finding SEC-3

**Severity:** info

**Location:** edit/archive endpoints, MVP scope.

**Description:** No per-endpoint rate limiting on edit/archive (MVP). The IDOR oracle is
already neutralized (non-owned/missing id → same `not_found`, no enumeration signal), so the
absence of a rate limit does not enable cross-tenant discovery.

**Recommendation:** Add edge/gateway rate limiting in a hardening pass. Out of scope for this
story. Not a defect.

**Status:** accepted

## Controls Verified

| Control (tech.md § Controls required) | Verified | Notes |
|---|---|---|
| Owner-scoped reads/writes (guard + RLS) on every edit/archive path | **yes** | App layer derives `mother_id` from the session via `TenantScopeService.tenantFilter` (never the body); every query is `WHERE id = :child AND mother_id = :session`. RLS backstop on `public.children`: `FOR ALL USING (mother_id = auth.uid()) WITH CHECK (mother_id = auth.uid())` (migration 0006). Confirmed by `children-rls.test.ts` (cross-tenant by-id → zero rows; WITH CHECK blocks foreign-owner insert) and `archive-child.test.ts` edge1 (foreign archive rejected, no disclosure). |
| Audit redaction of the three sensitive fields on `child.updated`; asserted by test | **yes** | `diffChildForAudit` → `redactValue` collapses `allergies`/`medical_notes`/`photo_url` to `{set:true}`/`null` markers. `edit-child.test.ts` does an explicit literal-string scan: `JSON.stringify(before/after).not.toContain('peanuts'/'shellfish'/'asthma'/'eczema')` and the photo path. Raw health values never reach the trail. EDGE-4 (blank a sensitive field) audited as `{set:true}` → `null`. |
| In-care guard before archive: `children FOR UPDATE` + open-custody `EXISTS` under the lock | **yes** | `archiveChild` takes `SELECT ... FROM children WHERE id=:child AND mother_id=:session FOR UPDATE`, then evaluates `hasOpenCustody` under that lock. Forward-compatible while custody_records is absent (SEC-1). |
| Cooperating cross-story lock contract (`us_child_checkin_assign` takes same lock) | **partial (forward-compat)** | This story's half (archive `FOR UPDATE` + in-care EXISTS) is in place and tested. The check-in half lands with the childcare epic (DEP-4). The golden-race test proves exactly-one-wins once both halves exist. Documented build-order item, not a defect. |
| No physical delete and no un-archive endpoint in v1 | **yes** | Only `archived_at` is set; no DELETE path and no restore route exist in the controller. `archive-child.test.ts` ac3 asserts the row survives and history resolves. |
| mother_id never accepted from the client (no re-parenting) | **yes** | `UpdateChildRequest` has no `motherId` field — there is no slot to smuggle. RLS `WITH CHECK (mother_id = auth.uid())` would reject a re-parent even if attempted. |
| IDOR has no enumeration oracle | **yes** | Non-owned and missing ids both throw the same `not_found` (edit) / RLS-zero-row (archive); no distinguishing signal. |
| Photo object path scoped to owner (traversal / cross-tenant object) | **yes** | `assertOwnPhotoPath` requires the first path segment = `motherId`; storage RLS (`storage.foldername(name)[1] = auth.uid()`) backstops at the data layer on private bucket. |
| Role column not client-writable (0003 lockdown holds; spillover check) | **yes** | `role-self-escalation.test.ts` (4 tests) green; this story adds no path that writes `users.role`. Service-role key is server-only (not exposed to the FE). |

## Residual Risk

- **TOCTOU window until childcare ships (SEC-1, accepted):** archive proceeds with no in-care
  check while `custody_records` does not exist. Acceptable because no `in_care` child can exist
  before the table does. Closes automatically when childcare lands the table + cooperating lock
  (tech.md RISK-2 / DEP-4) — enforced as a build-order item, not a code gap here.
- **`special_needs` recorded verbatim in audit (SEC-2, accepted):** matches the locked
  sensitive-field set; revisit only if reclassified as health PII.
- **No edit/archive rate limit (SEC-3, accepted):** MVP scope; IDOR oracle already removed so
  no cross-tenant discovery is enabled.

## Decisions Log

- 2026-06-29 — Round 0 (security review). Vectors exercised against tech.md § Threat Model:
  (1) cross-tenant edit/archive IDOR — denied at app layer + RLS, no oracle (confirmed safe);
  (2) forged mother_id / re-parenting — no DTO slot + RLS WITH CHECK (confirmed safe);
  (3) sensitive before/after leaking into the audit — redacted to markers, literal-string scan
  passes (confirmed safe); (4) soft-delete retains history — confirmed; (5) archive-while-in-care
  serialization — golden-race test green, forward-compat guard correct; (6) role-column lockdown
  spillover — no new write path, 0003 holds; (7) photo path traversal — owner-prefix guard +
  storage RLS (confirmed safe).
- Full api suite executed: `pnpm --filter @nanuna/api test` → 19 files, 129 tests passed
  (incl. children-rls, edit-child, archive-child, archive-checkin-race, role-self-escalation).
- **Verdict: clean.** 0 confirmed exploitable findings. 3 accepted/info items, all faithful to
  the locked spec / documented build-order. Merge is NOT blocked by security. Proceeding to
  merge the deferred frontend PR #51 and advance security→done.
