---
story_id: us_close_visit
status: clean
author: security-agent
created: 2026-07-03
loop_counter: 0
triggered_by: "money finalization + desk settlement (§10); child-safety in-care gate; exactly-once settlement; cross-tenant (mother) ownership on mark-paid"
---

# Security Review — Close visit & finalize the tab

## Scope

Authorized adversarial testing of the money-finalization + desk-settlement act
(`us_close_visit`) against the pain points in `stories/us_close_visit/tech.md`
§ Threat Model. Environment: **live dev Supabase (Postgres)** via the service-role
connection (server path) + the `authenticated`-role RLS harness (`asAuthenticated`,
rolled back). Never production.

Realms exercised: **Money / settlement**, **Tenancy / IDOR (mother ownership + RLS)**,
**Privilege (role authz)**, **Audit integrity**, plus the domain-specific **§10
child-in-care safety gate**.

Surface under test:
- `POST /v1/billing/visits/:id/close` (open → closed) — operator-only finalize.
- `POST /v1/billing/visits/:id/mark-paid` (closed → settled) — mother-own OR operator.
- `CloseVisitService.closeVisit` / `markVisitPaid` (the transactional core).
- `public.visits` RLS (migration `0009_visits.sql`) + settlement columns
  (`0017_visit_close_settle.sql`).

Adversarial suite added (does not exist in the verify test plan; attacker-shaped,
not coverage-duplicate):
`services/api/test/billing/close-visit-security.test.ts` — **17 tests, all pass.**
All seeded rows cleaned up; leftover-data check = 0.

## Findings

**No confirmed findings. No unconfirmed findings. No out-of-scope vectors.**

Every threat vector in tech.md § Threat Model was exercised with an attacker
payload/state and **refuted** (control confirmed effective):

| Vector (tech.md) | Method | Result |
|---|---|---|
| **TV-1** Close around a child still in care (safety bypass) — *critical* | Attempted force-close with an `admin` (highest role) while a child is `in_care`; a child slipping into care mid-review; reaching settle on an in-care visit. | **Refuted.** In-transaction gate rejects `409 children_in_care` with no override path — role does not matter (it is a state check, not an authz one). Visit stays `open`; no total, no event, no audit. Settle can't reach it (requires `closed`). |
| **TV-2** Double settlement / duplicate `billing.visit.settled` — *high* | 6× concurrent `mark-paid` interleaved with 3× concurrent re-`close` on the same visit (real parallel txns). | **Refuted.** Exactly one `visit.settled` audit + one `billing.visit.settled` event, visit-derived key `visit:<id>:settle`. Conditional `WHERE status='closed'` guard makes losers no-op. |
| **TV-3** Settle an unclosed / un-finalized visit (skip `closed`) — *high* | `mark-paid` on a still-`open` visit. | **Refuted.** `409 visit_not_closed` (`currentStatus:'open'`); no transition/event/audit. |
| **TV-4** Voided item slipping into the total (overcharge) — *med* | Close a visit whose largest line item is voided. | **Refuted.** Total = SUM over `voided_at IS NULL` only (1000+250, not +5000). |
| **TV-5** Non-operator closes a tab (privilege) — *high* | `closed_by` provenance; nanuna reaching `mark-paid` at the service layer. | **Refuted.** `closed_by`/`settled_by` come from the session Principal, never a body field (endpoints take no body). Nanuna → `403` at the service ownership re-check (defense in depth behind the RolesGuard). |
| **TV-6** Mother marks ANOTHER mother's visit paid (IDOR) — *med* | Attacker mother `mark-paid`s a victim's closed visit; worst-case forged-`motherId` principal. | **Refuted.** `403`, no transition/event/audit. Service re-checks `visit.mother_id === actor.motherId`; the signed `motherId` claim is the tenant root (forging it requires a valid victim token — blocked upstream by JWT signature + confirmed by the RLS backstop in TV-8). |
| **TV-7** Money tamper — client forces total / `payment_method` — *(contract)* | Pre-set a forged `total_gel=999999` on the row before close; check `payment_method`. | **Refuted.** Neither endpoint accepts a body; close RECOMPUTES the total from line items (forged 999999 discarded → 480); `payment_method` is fixed `'desk'` in MVP with no client route to `'wallet'`. |
| **TV-8** Cross-tenant visit read/write (RLS backstop / leak) | Attacker mother's `authenticated` token SELECTs + UPDATEs the victim's visit at the data layer. | **Refuted.** RLS SELECT returns 0 rows for the attacker (own-row + operator read only); there is no client UPDATE policy, so a mother self-settle write affects 0 rows. Owner + operator reads confirmed as controls. |
| **TV-9** Re-close / re-mark duplicating audit or re-emitting events | Re-settle a settled visit as the owning mother; audit on block vs real transition. | **Refuted.** Re-settle is a no-op — `settled_by`/`settled_at` unchanged (not hijacked), no second event/receipt. Audit written before/after on real transitions only; none on a blocked close. |

## Controls Verified

Every control from tech.md § Threat Model § Controls required:

| Control | Verified | Notes |
|---|---|---|
| Close: operator-only role guard | **yes** | `@Roles('reception_admin','admin')` on `close`; `closed_by` from session (TV-5). RolesGuard mechanism proven in identity; provenance confirmed here. |
| Mark-paid: mother-owns-visit OR operator (ownership re-check + RLS) | **yes** | Service re-check `visit.mother_id === actor.motherId`; cross-mother → 403 (TV-6); RLS own-row backstop (TV-8). |
| `closed_by` / `settled_by` from session (settled_by = whoever marked it) | **yes** | Taken from `Principal.userId`; no body field exists (TV-5, TV-7). |
| In-transaction in-care safety gate (hard block) on close | **yes** | Un-bypassable, no override, re-checked inside the close txn even for admin (TV-1). |
| Mark-paid requires `status='closed'` | **yes** | `409 visit_not_closed` on open; indirect enforcement of the §10 gate on settle (TV-3, TV-1). |
| Conditional state-transition updates (`WHERE status='open'` / `='closed'`) + visit-derived idempotency keys | **yes** | Exactly-once under 8–9 concurrent callers; keys `visit:<id>:close` / `:settle` (TV-2, race suite). |
| Non-voided-only sum | **yes** | Voided excluded; forged pre-set total discarded (TV-4, TV-7). |
| `AUDIT_LOG visit.closed` / `visit.settled` before/after; none on block/no-op | **yes** | Before/after captured on real transitions; none on block or no-op (TV-9). |

**Controls verified: 8 / 8.**

## Residual Risk

- **Desk-payment "fraud" (a mother marks her own visit paid without paying)** — *accepted by design (tech.md TV row + D-6).* In MVP money is collected at the desk regardless of who clicks; `settled_by` + `AUDIT_LOG visit.settled` record the actor for reconciliation, which is a desk/billing control, not a code block. Mother-mark is an intended action. No code change warranted.
- **RISK-1 cross-service custody read coupling** — non-security; documented in tech.md. The gate reads only stable `(visit_id, status)`.
- **Signed-`motherId` trust** — the service trusts the signed `app_metadata`/`sub` claim for tenant scope; forging it requires defeating JWT signature verification (out of this story's surface; the RLS backstop in TV-8 independently blocks any data-layer cross-tenant access). Acceptable.

## Decisions Log

- **2026-07-03 — Round 0, GREEN (clean pass).** Exercised all 8 threat vectors from
  tech.md § Threat Model plus the §10 in-care gate and audit integrity via a new
  adversarial suite (`close-visit-security.test.ts`, 17 tests, all pass) against the
  live dev DB. **Zero confirmed findings; zero unconfirmed.** 8/8 required controls
  verified. Notable confirmations: (a) the in-care gate is a state check with no role
  override — even `admin` cannot bypass it; (b) both money endpoints take no request
  body, so total & `payment_method` are purely server-derived (forged pre-set total is
  recomputed away); (c) RLS blocks cross-tenant read AND the absence of a client UPDATE
  policy blocks a mother self-settling at the data layer; (d) exactly-once holds under
  interleaved concurrent close + double mark-paid. Merge is **not** blocked by security.
  Frontend PR #96 to be merged by the security agent after the clean-pass gate_merge.
