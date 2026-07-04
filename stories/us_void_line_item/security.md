---
story_id: us_void_line_item
status: clean
author: security-agent
created: 2026-07-04
loop_counter: 0
triggered_by: "Voiding a line item mutates money on the tab (pre-settlement correction); tech.md sensitivity: true"
---

# Security Review — Void a line item pre-settlement

Authorized testing of the `tech.md` § Threat Model pain points against the live dev
environment (Supabase/Postgres via the fake-auth harness + `seedAuthUser`, `asAuthenticated`
RLS impersonation). Backend was merged (PR #82); this review clears the frontend lane
(PR #97, `feat/fe_us_void_line_item_v2`). Every threat vector was reproduced as a concrete
attack and **refuted** — no confirmed findings.

## Scope

Reviewed under authorized realms: **Money / settlement**, **PII / tenancy (RLS)**,
**Privilege / Admin**, **Audit integrity**.
Environment: **local / live dev DB** (never production). `DB_POOL_MAX=2` (shared 15-conn pooler).

Surfaces exercised:
- `POST /v1/billing/line-items/:id/void` — `VoidLineItemController` (role guard + Zod DTO + `voidedBy` from session).
- `LineItemsService.voidLineItem` — the transactional money-mutation core (FOR UPDATE + `status='open'` gate; conditional `WHERE voided_at IS NULL`; audit; total recompute).
- `public.line_items` / `public.visits` RLS policies — data-layer tenancy backstop.
- FE binding `apps/web/lib/billing/line-items.ts` `voidLineItem` + `void-line-item-panel.tsx` (PR #97 lane) — body shape, 403/409 handling.

Method: ran the merged void suites (`void-line-item.test.ts` 13, `void-line-item-race.test.ts` 1,
`void-line-item-authz.test.ts` 2, `line-items-rls.test.ts` 5) plus an **ephemeral adversarial probe**
(`void-line-item-security-probe.test.ts`, 6 tests, since removed) targeting body-tampering,
money integrity, settle-bypass, double-void, and audit leakage. FE unit tests (13) verified the
client sends only `reason` and routes denials through `authzFetch`.

## Findings

No confirmed findings. All threat vectors refuted. No `open` findings — merge is not blocked
by security.

<!-- Confirmed findings block merge (status: open). None found. -->

### Pain points tested (each refuted)

| # | Threat vector | Attack reproduced | Result |
|---|---|---|---|
| TV-1 | **Void-after-settle/close bypass** | Moved a visit to `payment_pending`, then voided a live item on it | Rejected `409 visit_settled`; `voided_at` stays NULL; `total_gel` unchanged (3000→3000); no audit written. The in-txn `FOR UPDATE` + `status='open'` re-check closes the race with `us_close_visit`. **REFUTED** |
| TV-2 | **IDOR / cross-tenant** | Mother A un-scoped `SELECT` + by-id fetch of Mother B's line item | RLS returns only her own rows; by-id read of another tenant's item = 0 rows (a valid id is never enough). **REFUTED** |
| TV-3 | **Mother client write (void) at data layer** | Mother A `UPDATE public.line_items SET amount_gel=1` / void of a line item | 0 rows affected — RLS `USING` hides the row; no client write policy. Defence-in-depth behind the app guard. **REFUTED** |
| TV-4 | **Privilege escalation** | Controller role metadata + guard wiring | `@Roles('reception_admin','admin')`, `JwtAuthGuard`+`RolesGuard` on the class; `mother`/`nanuna` excluded → 403 before any write. **REFUTED** |
| TV-5 | **Client tampering voided amount / new total / actor** | Over-populated body `{reason, amountGel, totalGel, voidedBy, voidedAt, voided, __proto__.role}` through the real `ZodValidationPipe` | `z.object({reason})` strips all unknown keys — only `reason` reaches the service. Persisted `voided_by` = session operator, never a client id. **REFUTED** |
| TV-6 | **Money integrity** | Voided items; asserted recompute | Total recomputes as exact SUM of non-voided `amount_gel` (integer tetri): 2050→1250→0. Voided rows keep original amounts (soft mark, not zeroed). Reason required — blank/whitespace rejected by Zod, no change, no audit. **REFUTED** |
| TV-7 | **Idempotency / double-void** | Re-voided the same item with a different reason; concurrent N parallel voids (golden race) | Re-void = no-op (`voided:false`); total does NOT drop again (700→700, no double decrement); original `voided_at`/`void_reason` preserved; exactly one audit row. Race: exactly one effective void, one audit, no 500. **REFUTED** |
| TV-8 | **Audit integrity / no leakage** | Inspected `line_item.voided` before/after JSON | `actor_user_id` = operator; before = live charge (`amountGel`=4200), after carries `voidReason`; no `password`/`token`/`jwt`/`secret`/`hash`/`authorization` substrings in the snapshot. One audit per real void; none on no-op/reject. **REFUTED** |
| TV-9 | **Silently reversing a service/childcare obligation** | Voided a `service` line item | Charge excluded from the tab total; no cross-service write (booking/custody untouched). **REFUTED** |

## Controls Verified

| Control (tech.md § Controls required) | Verified | Notes |
|---|---|---|
| Operator-only role guard; `voided_by` from session | yes | `void-line-item-authz.test.ts` (guard wiring) + probe_actor (persisted `voided_by`=operator, never client-supplied). |
| Required non-empty reason (Zod + optional DB CHECK) | yes | `VoidLineItemRequest = z.object({ reason: z.string().trim().min(1).max(300) })`; blank/whitespace rejected pre-DB (AC-2/EDGE-3), no audit. |
| In-transaction pre-settlement gate (`status='open'`) | yes | probe_settle_bypass + `void-line-item.test.ts` ac3: `payment_pending`/`settled` → `409 visit_settled`, item unchanged, total untouched. |
| Idempotent conditional update (`WHERE voided_at IS NULL`) | yes | probe_double_void + `void-line-item-race.test.ts` golden race: single effective void, single audit, no double decrement. |
| `AUDIT_LOG line_item.voided` before/after on every real void | yes | probe_audit + ac4: one audit per real void, correct actor, before=live/after=voided+reason; none on no-op/reject. |
| Cross-tenant RLS backstop (no client write policy) | yes | `line-items-rls.test.ts`: mother read-scoped to her own visit; no mother insert/update policy. |

6/6 controls verified.

## Residual Risk

- **Body tampering is defended by Zod strip semantics** (`z.object` drops unknown keys). Should the
  DTO ever be changed to `.passthrough()`, or the service ever read raw body fields, the actor/amount
  guarantees would need re-verification. Low residual; noted for future changes to the void contract.
- Event-publish is best-effort after commit (never rolls back a committed void) — acceptable per
  design; a dropped `billing.line_item.voided` event only delays a downstream display refresh, never
  affects tab money (which is server-authoritative).

## Decisions Log

- **2026-07-04 — Round 0 (clean pass).** Exercised 9 threat vectors across Money/settlement, RLS/tenancy,
  Privilege, and Audit realms. Ran the merged void suites (21 tests) + an ephemeral adversarial probe
  (6 tests, removed after) + FE unit tests (13). All vectors reproduced as concrete attacks and refuted;
  6/6 required controls verified. **0 confirmed findings.** Merge not blocked by security. All seeded
  test data cleaned up (0 leftover `secvoid_*` users / `SecItem` catalog rows). Frontend PR #97 to be
  merged before `advance(security→done)`.
