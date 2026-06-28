---
story_id: us_create_child_profile
status: clean
author: security-agent
created: 2026-06-29
loop_counter: 0
triggered_by: "sensitive child health PII (allergies/medical_notes/photo) + tenancy spine — tech.md sensitivity: true"
---

# Security Review — Create a child profile

Authorized risk-triggered testing of Nanuna's own services and infrastructure (local/dev
Supabase). Exercised the threat-model pain points in `stories/us_create_child_profile/tech.md
§ Threat Model`. No confirmed exploitable findings — merge is not blocked by security.

## Scope

Reviewed under authorized realms: **PII / KYC** (child health data), **Tenancy / RLS**
(mother↔child ownership spine), **File upload** (private `child-photos` Storage bucket), **Auth**
(role-column lockdown still holding).

Environment: **live dev** Supabase (creds in `services/api/.env`) — never production.

Surface exercised:
- `POST /v1/profiles/children` + `GET /v1/profiles/children` (`ProfilesController`/`ProfilesService`).
- Postgres RLS on `public.children` (migration `0006_children.sql`).
- Storage RLS on the private `child-photos` bucket (migration `0006_children.sql`).
- `AUDIT_LOG child.created` redaction (`redactChildForAudit` in `dto/child.dto.ts`).
- `public.users.role` column lockdown (migration `0003`) re-confirmed unbroken.
- Frontend PR #49 data-access layer (`apps/web/lib/profiles/children.ts`, `add-child-form.tsx`,
  `children-list.tsx`) for sensitive-data-in-URL / secret-key leakage.

Vectors exercised: **6** (all threat-model vectors). Confirmed open: **0**. Unconfirmed: **0**.
Out-of-scope: **0**.

## Findings

No confirmed, reproduced, exploitable vulnerabilities. Each threat vector was probed against the
live dev stack and behaved as the controls require. Per-vector results:

### TV-1 — Cross-tenant read / IDOR (mother A reads mother B's child) — NOT EXPLOITABLE

**Severity:** high (if present) — **Status:** mitigated (confirmed safe)

**Location:** `public.children` RLS (0006) + `TenantScopeService.tenantFilter` + `ProfilesService`.

**Probe & result:** Against the live DB, impersonating mother A's real JWT (`authenticated` role):
- An **un-scoped** `SELECT * FROM public.children` (no app-layer `WHERE`) returned **only** mother
  A's row, never mother B's.
- A deliberate **by-id** fetch of mother B's child returned **zero rows** (a valid id is not enough
  — no enumeration oracle).
- Listing both ids returned only mother A's id.
- App-layer path: `ProfilesService.listChildren` scopes every read by the session-derived
  `mother_id` (`tenantFilter` throws `Forbidden` for any non-mother principal).
- Operator (`reception_admin`) read across mothers succeeds via the explicit operator-read policy
  (intended, AC-3 / §4-§7).

Reproduced by the committed suite: `test/profiles/children-rls.test.ts` (5/5 green) and
`test/profiles/create-child.test.ts` `listChildren — scoped to the session mother`.

### TV-2 — Forged ownership (client sets `mother_id` to attach to another mother) — NOT EXPLOITABLE

**Severity:** high (if present) — **Status:** mitigated (confirmed safe)

**Location:** `ProfilesService.createChild` + `CreateChildRequest` DTO + RLS `WITH CHECK` (0006).

**Probe & result:** `mother_id` is **not** a field in `CreateChildRequest` — it is impossible to
supply via the body; the service always sets it from `tenantFilter(principal)` (= `auth.uid()`).
As a data-layer backstop, an attempt (mother A's JWT) to `INSERT` a `children` row with
`mother_id = motherB` is rejected by the own-row `WITH CHECK` policy. Reproduced:
`children-rls.test.ts` `RLS WITH CHECK blocks a mother inserting a child owned by ANOTHER mother`.

### TV-3 — Sensitive health data leaking into the audit trail — NOT EXPLOITABLE

**Severity:** high (if present) — **Status:** mitigated (confirmed safe)

**Location:** `redactChildForAudit` (`dto/child.dto.ts`) + `ProfilesService.createChild` audit write.

**Probe & result:** Created a child with `allergies: 'peanuts'`, `medicalNotes: 'asthma — inhaler'`,
`photoUrl: '<motherId>/child/photo.jpg'`. The `audit_log.after` JSON was scanned: it contains
**none** of the raw values (`peanuts`, `asthma`, `inhaler`, `photo.jpg`) — only presence markers
(`{set: true}`) for `allergies`/`medicalNotes`/`photoUrl`. The `profiles` module emits **no**
application logs at all (no `console.*`/`Logger`), so no app-log leak path exists. Reproduced:
`create-child.test.ts` `ac2_…REDACTS allergies/medical_notes/photo_url in the audit after`.

> Note (advisory, not a finding): `special_needs` is stored **raw** in the audit `after`. This is
> faithful to the locked spec/tech contract (only `allergies`/`medical_notes`/`photo_url` are
> designated sensitive for redaction in §M+2). The §4 vs §M designation discrepancy is a product
> decision flagged upstream — explicitly out of scope to loop on.

### TV-4 — Photo exposure via public/guessable URL — NOT EXPLOITABLE

**Severity:** high (if present) — **Status:** mitigated (confirmed safe)

**Location:** Storage bucket `child-photos` (0006); FE upload helper (PR #49).

**Probe & result:** Confirmed the bucket is **private** (`getBucket().public === false`). Requesting
the anon "public URL" for a private object did **not** return the bytes. Only the object **path**
(never bytes, never a public URL) is stored in `children.photo_url` and sent by the FE.

### TV-5 — Photo pointer / Storage cross-access (mother A reads/writes mother B's object) — NOT EXPLOITABLE

**Severity:** medium–high (if present) — **Status:** mitigated (confirmed safe)

**Location:** Storage path-prefix RLS (0006) + `ProfilesService.assertOwnPhotoPath` + FE
`buildPhotoPath`.

**Probe & result:** Live probe with the **publishable key + mother A's real JWT** against the
Supabase Storage HTTP API (temporary probe, run then removed — not committed):
- Mother A **can** upload + download her **own** object (`<A>/…`).
- Mother A **cannot** download mother B's object (`<B>/…`) — RLS denies, no bytes returned.
- Mother A **cannot** list mother B's prefix.
- Mother A **cannot** upload into mother B's prefix — `WITH CHECK` denies.

Server-side, `assertOwnPhotoPath` rejects a `photoUrl` whose first segment ≠ caller's `mother_id`
(`create-child.test.ts` `rejects a photoUrl that points outside the caller's own prefix`). The FE
builds the path as `<motherId>/<rand>.<ext>` so it always lands under the owner prefix.

### TV-6 — Oversized free-text / payload DoS — NOT EXPLOITABLE (low)

**Severity:** low — **Status:** mitigated (confirmed safe)

**Location:** Zod `FREE_TEXT_MAX=2000` caps + Postgres length `CHECK`s (0006).

**Probe & result:** Free-text fields are capped at 2000 chars by Zod (rejected inline, not
truncated) and backstopped by DB `CHECK` constraints; `name ≤ 200`, `photo_url ≤ 1024`. Covered by
`child-dto.test.ts` boundary cases.

### Adjacent control re-check — role-column lockdown (SEC-1 / migration 0003) — STILL HOLDS

**Status:** mitigated (confirmed safe). A mother cannot escalate her own `public.users.role` via an
anon-PostgREST PATCH (publishable key + own JWT) — the table-wide `UPDATE` revoke + column re-grant
and the `WITH CHECK` self-update policy still block it. The Supabase **secret key** is referenced
**only** server-side / in test helpers; no FE file (`apps/web/**`) references it. Reproduced:
`test/identity/role-self-escalation.test.ts` (4/4 green).

---

## Controls Verified

| Control (from tech.md § Controls required) | Verified | Notes |
|---|---|---|
| `mother_id` session-derived only; request body `mother_id` rejected/ignored | yes | Not a DTO field; service sets it from `auth.uid()`; RLS `WITH CHECK` backstop. |
| RLS on `public.children` (own-row) backing the application guard | yes | Un-scoped + by-id cross-tenant reads denied at the DB layer (live probe). |
| Private `child-photos` bucket with path-prefix RLS; reads via signed URLs only | yes | Bucket private; cross-prefix read/list/write denied; public URL serves no bytes. |
| Audit redaction of all three sensitive fields, asserted by test | yes | `allergies`/`medical_notes`/`photo_url` → `{set:true}`; no raw values in `after`; no app logs. |

4/4 controls verified.

## Residual Risk

- **RISK-1 (accepted, advisory):** two-step photo upload can orphan an unreferenced (still private)
  Storage object. Blast radius = storage cost + a private stray object; no confidentiality impact.
  Post-v1 sweep — do not block.
- **`special_needs` not redacted in audit (advisory):** faithful to the locked spec/tech contract;
  the §4/§M sensitivity-designation discrepancy is a product decision flagged upstream. Not an
  exploit; does not block.
- **MVP rate-limit (advisory):** no per-endpoint rate limit on create; field caps + body limits
  bound payload-DoS. Acceptable for MVP per scope.

These are accepted/advisory per the review charter and do **not** trigger a `security→dev` loop.

## Decisions Log

- 2026-06-29 — Round 0 (initial). Exercised all 6 threat-model vectors + the adjacent role-lockdown
  control against the live dev stack. Ran the full `@nanuna/api` suite: **101/101 green**
  (incl. `children-rls`, `create-child`, `role-self-escalation`). Wrote and ran a temporary live
  Storage cross-access probe (publishable key + real mother JWTs): **6/6** — bucket private, no
  cross-prefix read/list/write, no public-URL byte leak; probe then **removed** (not committed).
  Reviewed FE PR #49 — no sensitive data in URLs/query/titles, photo avatar deliberately omits the
  Storage path, no secret-key reference in `apps/web/**`.
  **Verdict: clean — 0 confirmed open findings. Merge not blocked by security.**
