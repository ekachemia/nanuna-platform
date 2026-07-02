---
story_id: us_open_visit
status: needs-test
author: verify-engine
created: 2026-07-02
last_run: 2026-07-02
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Open the single visit on arrival [layer=be]

The VISIT spine (§1/§6). Money-sensitive (`sensitivity: true`). The correctness
boundary is the §M+3.2 single-open-visit golden race, enforced at the DB by the
partial-unique index `visits_one_open_per_mother` — verified with real parallel
transactions, not mocks.

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 open creates one row + audit + event | spec.md | `open-visit.test.ts::ac1_creates one open row ...` | integration | ✓ exists |
| AC-2 re-open reuses, no dup, no audit/event | spec.md | `open-visit.test.ts::ac2_second open returns the same row ...` | integration | ✓ exists |
| AC-2 reuse returns LIVE row (preserves total) | spec.md | `open-visit.test.ts::ac2_reuse returns the LIVE row ...` | integration | ✓ exists |
| AC-3 single-open enforced at DB (partial-unique) | spec.md | `open-visit-race.test.ts::race_N concurrent opens ...` | integration/concurrency | ✓ exists |
| AC-4 unknown / non-mother id rejected | spec.md | `open-visit.test.ts::ac4_opening for an unknown user id ...` / `ac4_opening for a non-mother ...` | integration | ✓ exists |
| AC-4 operator-only (RolesGuard binding) | spec.md | `identity/authz.guard.test.ts` (shared guard: mother/nanuna→403) + `visits-rls.test.ts::rls_a mother has NO insert policy` | unit + integration | ✓ covered |
| EDGE-1 concurrent opens = golden race | spec.md | `open-visit-race.test.ts` (3 tests: N=8, repeated rounds, 2-way loser) | integration/concurrency | ✓ exists |
| EDGE-2 prior settled/payment_pending → new open | spec.md | `open-visit.test.ts::edge2_a settled prior visit ...` / `edge2_a payment_pending prior visit ...` | integration | ✓ exists |
| EDGE-3 unknown / non-mother target | spec.md | (same as AC-4 tests) | integration | ✓ exists |
| EDGE-4 total_gel = 0 tetri at open | spec.md | `open-visit.test.ts::ac1_ ...` (asserts totalGel===0, integer bigint) | integration | ✓ exists |
| Typed contract (Zod OpenVisitRequest) | tech.md | `open-visit.test.ts::dto_ ...` (missing / non-uuid / valid) | unit | ✓ exists |
| Tenant scope — mother reads own visit (service) | tech.md/threat | `open-visit.test.ts::mother_own_read ...` (2 tests) | integration | ✓ exists |
| **Tenant scope — RLS cross-tenant read denied** | tech.md threat model | `visits-rls.test.ts` (5 tests) | integration/RLS | ✓ **verify-added** |
| Audit `visit.opened` on create only | tech.md | `open-visit.test.ts` (audit count asserts in AC-1/AC-2/race) | integration | ✓ exists |
| RISK-1 partial index ON CONFLICT infers | tech.md | `open-visit-race.test.ts` (reuse = created:false, never 500) | integration | ✓ exists |
| RISK-2 loser read-back sees committed winner | tech.md | `open-visit-race.test.ts::race_two ... loser resolves ...` | integration | ✓ exists |

## Gap Analysis

- **Filled:** `visits-rls.test.ts` — the RLS data-layer backstop for `public.visits`
  was missing. The threat model names "Mother reads/opens another mother's tab"
  (IDOR) as a med-impact vector mitigated by RLS `mother_id = auth.uid()`, and the
  migration 0009 ships the policies, but no test proved them. Every sibling tenant
  table (`children`, `services`) carries this backstop; visits (money) did not.
  Added 5 cases mirroring `profiles/children-rls.test.ts`: un-scoped SELECT returns
  only own row; by-id fetch of another mother's visit → 0 rows; cannot widen via
  `IN`; operator reads across mothers; a mother has no INSERT policy (defence in
  depth for AC-4).
- **Considered, not added:** a dedicated e2e HTTP test of the controller's
  `@Roles('reception_admin','admin')` 403 path. The RolesGuard is exhaustively
  tested at the identity layer (`authz.guard.test.ts` proves mother/nanuna → 403
  generically) and is a shared, declaratively-bound guard; a per-controller repeat
  would be redundant. The RLS insert-denial test additionally covers a mother being
  unable to open a visit at the data layer. Not a coverage gap.

## Code Review

Reviewed the diff (`billing.service.ts`, `billing.controller.ts`, `visits.ts`,
`0009_visits.sql`, DTOs, events) against `tech.md` (contract) and `spec.md` (ACs).

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance | none | DTOs match the Typed Contract Slot exactly (OpenVisitRequest / VisitDto / OpenVisitResponse / BillingVisitOpenedEvent). 201 on create, 200 on reuse via `res.status(created ? 201 : 200)`. |
| §M+3.2 golden race fidelity | none | `INSERT ... ON CONFLICT ... DO NOTHING RETURNING` targets the partial-unique index with the `WHERE status='open'` predicate (RISK-1 mitigated); DB is the single-open authority, no app check-then-insert (D-2). |
| Audit atomicity | none | `visit.opened` audit is written in the SAME transaction as the create, on genuine create only; reuse writes nothing (AC-2/D-3, §M+2). before=null, after=snapshot. |
| Event after commit | none (advisory) | Event published AFTER commit, only on create; publisher never throws so a publish failure cannot roll back a committed visit. Correct ordering. |
| Money model | none | `total_gel bigint NOT NULL DEFAULT 0 CHECK (>=0)`, integer tetri (§M+1/D-4); `mode:'number'` in Drizzle. No amount computed here. |
| opened_by from session | none | `operator.userId` used for `opened_by` and audit actor; never from the request body (§3). Body carries only `motherId`. |
| Mother validation | none | Validated inside the txn before insert; unknown / non-mother → `NotFoundException unknown_mother`, no write (AC-4/EDGE-3). |
| Tenancy / RLS | advisory (now covered by added test) | RLS policies present in 0009 (mother own-read, operator-read, no client write). Was untested; verify added `visits-rls.test.ts`. |
| `getOwnOpenVisit` scope | none | Scope is `operator.motherId` from the session, never a client id; non-mother → 403; no open → 404 (scoping-tenant-queries). |

No blocking findings. One advisory (missing RLS test) resolved by the added test.

## Acceptance-coverage gate (Phase 3c)

Every `AC-N` maps to at least one passing test; every `EDGE-N` maps to a passing
test. Gate: **PASS** — confirmed by the green suite run below.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | pass | 0 | `DB_POOL_MAX=8`, serialized full-suite runner. 26 test files / 195 tests passed in 240s. Typecheck clean. No EMAXCONNSESSION. Golden race (open-visit-race.test.ts, 3 tests) green; verify-added visits-rls.test.ts (5 tests) green. |

## Coverage Summary

- ACs covered: 4/4
- EDGEs covered: 4/4
- RISKs tested: 2/2 (RISK-1, RISK-2)
- Golden race: covered (real parallel transactions, N=8 + repeated rounds + 2-way)
- Tenant scope: service-level + RLS data-layer backstop (verify-added)
- Golden tests: all passing (suite run below)

---

## Verify — [fe]

**Layer:** fe · **Branch:** feat/fe_us_open_visit · **PR:** #61 · **Run date:** 2026-07-02 ·
**loop_counter (fe):** 0

The frontend delta for the VISIT spine: the operator-only **open** action on
`/console/today`, the canonical **Visit Tab** open-state at `/console/visits/:visitId`, and
the mother's **own tab** at `/app/tab`. The correctness boundary the fe owns is the read-side
**money seam (tetri → ₾ VAT-incl., integer minor units, no float drift)** and the **idempotent
re-open** surfacing (200/`created:false` ⇒ reuse banner, never an error — D-3). Backend PR merged;
this lane binds the merged billing contract.

### Coverage Matrix [fe]

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 open → land on empty tab, status Open, ₾0.00 | spec.md | `visits_client.test.ts::ac1_maps_201_created_true_to_opened` + `open_visit.spec.ts::ac1_open_new_visit_lands_on_empty_tab_total_zero` | unit + e2e | ✓ exists |
| AC-2 re-open reuses → same tab + neutral banner, live total | spec.md | `visits_client.test.ts::ac2_maps_200_created_false_to_reused_no_error` + `open_visit.spec.ts::ac2_reuse_shows_already_open_banner_on_same_tab` | unit + e2e | ✓ exists |
| AC-3 idempotent — reuse never surfaced as 500/error (fe mapping) | spec.md | `visits_client.test.ts::ac2_maps_200...` (created:false ⇒ reused, not error) + e2e reuse | unit + e2e | ✓ exists |
| AC-4 operator-only — non-operator 403 → /403, no tab painted | spec.md | `open_visit.spec.ts::ac4_non_operator_403_redirects_and_never_paints_a_tab` | e2e | ✓ exists |
| AC-4 non-mother target rejected (unknown_mother, no visit) | spec.md | `visits_client.test.ts::edge3_maps_404_to_unknown_mother_no_visit` + `open_visit.spec.ts::edge3_unknown_mother_shows_inline_error_no_navigation` | unit + e2e | ✓ exists |
| EDGE-1 double-click opens only once (single-submit guard) | spec.md | `open_visit.spec.ts::edge1_double_click_opens_only_once` (POST fires exactly 1×) | e2e | ✓ exists |
| EDGE-3 unknown / non-mother id → inline error, no navigation | spec.md | `open_visit.spec.ts::edge3_...` + `client_guard_rejects_malformed_mother_id_no_request` | e2e | ✓ exists |
| EDGE-4 ₾0.00 at open (empty tab, VAT-incl.) | spec.md | `visits_client.test.ts::edge4_formatGel_renders_zero_as_₾0.00_at_open` + e2e "₾0.00" visible | unit + e2e | ✓ exists |
| EDGE-2 prior settled/payment_pending → new open | spec.md | (n/a to fe — backend index scope; fe renders whatever visit is returned) | — | ⚠ backend-owned, not fe-testable |
| **Money seam — tetri→GEL, no float drift** (boundaries) | tech.md §M+1/D-4 | `visits_client.test.ts::verify_formatGel_no_float_drift_on_boundary_tetri` + `verify_tetriToGel_no_float_drift_on_boundary_tetri` | unit | ✓ **verify-added** |
| **Cold deep-link to Visit Tab (no handoff)** — prompt, not error | ux.md UX-D1 / build deviation | `open_visit.spec.ts::verify_cold_deeplink_to_visit_tab_shows_prompt_not_error` | e2e | ✓ **verify-added** |
| Mother own-tab — populated (VAT-incl. total) | tech.md / ux | `my_tab.spec.ts::mother_sees_own_open_tab_with_vat_inclusive_total` | e2e | ✓ exists |
| Mother own-tab — empty (404 → friendly, not error) | ux (required UI state) | `my_tab.spec.ts::empty_state_when_no_open_visit_404` + `visits_client.test.ts::maps 404 to none` | unit + e2e | ✓ exists |
| Mother own-tab — error + retry recovery | ux (required UI state) | `my_tab.spec.ts::error_state_offers_retry_then_recovers` | e2e | ✓ exists |
| Own-tab loading state | ux (required UI state) | `my-tab.tsx` loading phase (role=status), exercised by e2e transitions | e2e | ✓ covered |
| i18n ka+en parity (all us_open_visit keys) | Stack (Georgian+English) | `i18n.test.ts::has identical keys in every locale` + no-empty-value assert | unit | ✓ covered |
| a11y — roles + accessible names on interactive elements | ux WCAG AA | e2e uses getByRole(heading/button/link/region) + getByLabel("Mother ID"); status pill = text | e2e | ✓ covered |

### Gap Analysis [fe]

- **Filled (verify-added, unit):** `verify_formatGel_no_float_drift_on_boundary_tetri` +
  `verify_tetriToGel_no_float_drift_on_boundary_tetri`. The task flags "no float drift" as a hard
  money concern; the build's money tests covered 0/1/1250/5000 but not the classic IEEE-754 traps
  (0.10, 1.05, 10.05) or a large tab. Boundary-value analysis (designing-test-cases) says test the
  representation traps + the single-trailing-zero case + a large value. All render exactly 2 dp with
  no drift — confirms the integer-minor-units model (§M+1/D-4) is correct at the read seam.
- **Filled (verify-added, e2e):** `verify_cold_deeplink_to_visit_tab_shows_prompt_not_error`. The
  Visit Tab has a reachable **cold** phase (deep-link with no sessionStorage handoff — a consequence
  of the build's accepted deviation: no GET-visit-by-id in this story's contract). It was untested; a
  reachable UI state must be covered. Confirms it degrades to a neutral prompt + "Today / Arrivals"
  link, never an error boundary. (Assertion scoped to the "Visit tab" region — a bare
  getByRole("alert") also matches Next.js dev-mode's empty route-announcer portal.)
- **Fixed (test bug, mine):** the first cut of the cold-landing test asserted a global
  `getByRole("alert").toHaveCount(0)` and failed — it matched the framework's dev-only announcer
  portal, not the component. Product behavior was correct (page snapshot showed only the
  status-prompt + link). Re-scoped the assertion to the VisitTab region. No product code touched.
- **Considered, not added:** EDGE-2 (prior settled/payment_pending → fresh open) is a backend index-
  scope concern already covered in the be lane; the fe simply renders whatever VisitDto the merged
  API returns, so there is no distinct fe behavior to assert. Not an fe coverage gap.

### Code Review [fe]

Reviewed the diff (`lib/billing/visits.ts`, `today-arrivals.tsx`, `visit-tab.tsx`, `my-tab.tsx`,
page shells, `i18n/messages.ts`) against `tech.md` (merged contract) and `spec.md` (ACs).

| Finding | Severity | Notes |
|---|---|---|
| Contract conformance | none | `VisitDto` / `OpenVisitResponse` mirror the Typed Contract Slot verbatim (`totalGel` = tetri integer). `openVisit` maps 201⇒opened, 200⇒reused off the authoritative `created` flag; 404⇒unknown_mother; other non-ok⇒error. `getOwnVisit` maps 200⇒open, 404⇒none, else error. |
| Money seam (tetri→₾, no float drift) | none | Single read-side seam `tetriToGel`/`formatGel` (`tetri/100` + `toFixed(2)`); no component formats money by hand. Boundary tests (verify-added) confirm no drift; integer-minor-units in, display-only out — no amount computed (§M+1/D-4). |
| Idempotent re-open surfacing (D-3) | none | Reuse (200/`created:false`) is `{status:"reused"}`, never `error`; the tab shows a neutral, dismissible `role="status"` banner (text+icon, not colour). The FE never treats reuse as a failure. Live total is read back and shown (e2e ₾34.00), not ₾0.00. |
| opened_by / scope from session, not client | none | Request body carries only `motherId`; `opened_by` is server-derived (§3). Own-tab reads `/visits/me` (RLS `mother_id = auth.uid()`), never a client id — no IDOR surface on the fe. |
| Operator-only UI gate (AC-4) | none | All writes route through `authzFetch` → a 403 redirects to `/403` before any tab is painted (e2e asserts no "Visit tab" heading after redirect). Backend RolesGuard + RLS remain authoritative; this is the UI gate only. |
| Required UI states reachable | none | Today: idle / validation-error / in-flight (spinner+disabled) / unknown-mother / server-error. Visit Tab: landed-open / reuse-banner / cold-prompt. My tab: loading / empty / error+retry / populated. All exercised by tests. |
| i18n (no hardcoded literals) | none | Every user string via `t(locale, key)` from the catalog; ka+en full parity (`satisfies` + parity test). Uses `t("en", …)` — the ESTABLISHED sibling convention across all console/operator components (reception-desk, catalog, staff); dynamic locale routing is deferred per Stack. Not a per-story regression. |
| Coral Crush tokens (no raw hex) | none | grep for `#[0-9a-f]{3,8}` across all four new files: NONE. Colours/spacing/radius via `var(--…)` design tokens only. |
| a11y | none | Interactive elements carry roles + accessible names (labelled `Mother ID` input, named buttons/links, `region` landmarks, status pill = text not colour alone, focusable header for post-open focus move). |
| App-Router paths / session-handoff deviation | none (accepted) | Documented deviations: App-Router route dirs, and sessionStorage handoff for the Visit Tab because this story's contract has no GET-visit-by-id. Both are called out in code + ux UX-D1 and are acceptable per the task brief; the cold-landing fallback is now tested. |

**No blocking findings.** Verify added 2 unit + 1 e2e test and fixed 1 self-authored test bug. No
product code modified.

### Acceptance-coverage gate (Phase 3c) [fe]

Every `AC-N` maps to ≥1 passing test (AC-1/2/3/4 above); every fe-relevant `EDGE-N` maps to a
passing test (EDGE-1/3/4; EDGE-2 is backend-owned, out of fe scope). **Gate: PASS.**

### Run Results [fe]

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-02 | fail→fixed | 1 (self test bug) | Cold-landing e2e failed on an over-broad `getByRole("alert")` matching Next.js dev announcer portal. Product correct; re-scoped the assertion. |
| 2 | 2026-07-02 | pass | 0 | Unit 166/166 (visits_client 14, +2 verify money-boundary). E2E 111/111 (open_visit 10 incl. verify-added cold-landing; my_tab 3). Typecheck clean. |

### Coverage Summary [fe]

- ACs covered: 4/4
- EDGEs covered: 3/3 fe-relevant (EDGE-2 backend-owned)
- Money seam: tetri→₾ conversion verified with float-drift boundary cases (verify-added)
- Idempotent re-open: verified (200/created:false ⇒ neutral reuse banner, never error)
- Required UI states: loading / empty / error+retry / populated / reuse / cold — all reachable + tested
- i18n: ka+en parity (all keys, no empties) via lookups; no hardcoded literals; no raw hex (tokens only)
- Result: **GREEN** — routing to Security (sensitivity: true); fe PR #61 merge deferred to Security agent
