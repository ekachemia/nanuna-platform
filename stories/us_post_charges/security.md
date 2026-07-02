---
story_id: us_post_charges
status: clean
author: security-agent
created: 2026-07-02
loop_counter: 0
triggered_by: "money-handling — posts LINE_ITEMS (charges) to a visit tab; amount snapshotting, exactly-once event de-dupe, operator authz, open-visit boundary (tech.md sensitivity: true)"
---

# Security Review — Post charges to the tab

Authorized adversarial testing of the `stories/us_post_charges/tech.md` § Threat Model
against the live dev environment (Supabase Postgres, migrations 0001–0014 applied). Backend
merged (PR #65); frontend PR #71 under review. All probes exercised the real merged backend
service (`LineItemsService`) and the DB constraints/RLS the FE binds to; the FE client
(`apps/web/lib/billing/line-items.ts`) was reviewed statically. No production systems touched;
all seeded data cleaned up (verified 0 leftover rows).

## Scope

Reviewed under authorized realms: **Money / settlement**, **Tenancy / RLS (IDOR)**, **Privilege / Admin**.
Environment: **local worktree + live dev Supabase DB** (never production).

- `POST /v1/billing/visits/:id/line-items` — reception café/retail post (`line-items.controller.ts`, `line-items.service.ts#postCharge`)
- `GET  /v1/billing/visits/:id/line-items` — tab read (RLS-backed for mothers)
- Event-driven consume: `scheduling.booking.done` → `service` line item; `childcare.custody.released` → `childcare` line item (`consumeBookingDone` / `consumeCustodyReleased`)
- DB backstops: `public.line_items` CHECK constraints (`amount_gel > 0`, `quantity > 0`, description length), the `line_items_event_dedupe` partial-unique index, and RLS policies (migration 0014)
- FE binding `apps/web/lib/billing/line-items.ts` + `post-charge-panel.tsx`

## Findings

**No confirmed findings. No unconfirmed findings.** Every threat vector in tech.md § Threat Model
was exercised and refuted. Details of each probe below (all confirmed SAFE).

### Threat vectors tested (all refuted)

| # | Vector (tech.md) | Method | Result |
|---|---|---|---|
| TV-1 | Client sets the price / amount (forged money field) | Zod DTO parse with forged `amountGel`/`priceGel`/`type`/`sourceRef`/`createdBy`; service post + assert persisted amount = catalog `price_gel × quantity` | **SAFE** — DTO strips all unknown keys (only `catalogItemId`+`quantity` survive); amount snapshotted server-side from catalog; `type`/`sourceRef`/actor derived server-side, never from body. |
| TV-2 | Negative / zero / non-integer / overflow quantity | DTO parse of `{0,-1,-1000,1.5}`; service-layer bypass with `quantity=-5`; huge `quantity=1e6` | **SAFE** — DTO rejects (`z.number().int().positive()`); DB CHECK `quantity>0` + `amount_gel>0` reject the negative at the data layer (defence in depth, 0 rows landed); huge qty preserves exact precision (1e9 tetri, within 2^53), total matches. |
| TV-3 | Catalog edit silently re-pricing a posted tab (retroactive) | Post at price 1000, then `UPDATE catalog_items SET price_gel=9999`; re-read the row | **SAFE** — persisted `amount_gel` unchanged (snapshot held, D-3); read never re-derives from live catalog. |
| TV-4 | Duplicate event double-charging | (covered by verify golden race `line-items-dedupe-race.test.ts`); re-confirmed redelivery no-op + no second audit | **SAFE** — partial-unique `(visit_id, source_ref)` + `ON CONFLICT DO NOTHING`; second delivery `created:false`, exactly one row, one audit. |
| TV-5 | Charge landing on a closed/settled tab (overcharge after close) | Reception post to `payment_pending` and `settled` visits; event consume to `settled` visit | **SAFE** — `FOR UPDATE` lock + `status='open'` assertion rejects with `visit_not_open` on all three; 0 rows landed. Event with no visit → surfaced `no_open_visit` (D-4), not silently dropped. |
| TV-6 | Non-operator posting charges (privilege / IDOR) | Static review of `RolesGuard` (fail-closed, no-principal→403) + `@Roles('reception_admin','admin')` on POST; existing `line-items-authz.test.ts` proves mother/nanuna→403; RLS test proves no client write policy | **SAFE** — app guard denies non-operators (403); data layer has no client INSERT/UPDATE policy (a leaked mother token cannot post at the DB either). |
| TV-7 | Posting a deactivated SKU | Service post of an `active=false` catalog item | **SAFE** — `item_unavailable`, 0 rows. |
| TV-8 | Mother reading another mother's tab line items (cross-tenant IDOR) | (covered by verify `line-items-rls.test.ts`) — un-scoped SELECT + by-id fetch of mother B's row as mother A | **SAFE** — RLS `visits.mother_id = auth.uid()`; mother A sees only her rows; mother B's row returns 0 rows on direct by-id fetch (a valid id is never enough); operator reads across mothers. |
| TV-9 | Tampered / forged event amount | Reviewed: producers (scheduling/childcare) compute amounts; event source authenticated in-process (monolith). | **ACCEPTED (documented residual)** — in-process trust boundary for v1; tech.md TV states "Wave 2 external bus must sign/validate". Not reachable via any client HTTP path in this story (event handlers are not HTTP-exposed). See Residual Risk. |
| TV-10 | Audit integrity / actor forgery | Assert one `line_item.posted` per genuine post with actor = session operator (not client); redelivery writes no second audit; system-posted actor is null | **SAFE** — audit written in the same transaction as the insert (rolls back together); actor is `principal.userId` for reception, null for system events; no second audit on de-dupe no-op. |

**Probe harness:** 14 adversarial cases, real parallel/serial transactions against the live dev
DB via the fake-auth + `seed-auth-user` harness. 14/14 passed (one transient `EMAXCONNSESSION`
pooler-exhaustion on the shared 15-conn pooler — environmental, re-ran clean, not a finding).
The probe file was removed after the run (not a product test); all seeded users/visits/catalog
items/line-items/audit rows cleaned up (verified 0 leftover).

## Controls Verified

| Control (tech.md § Controls required) | Verified | Notes |
|---|---|---|
| Partial-unique de-dupe index for event-driven charges + idempotent insert | yes | `line_items_event_dedupe` present; golden race + redelivery probe confirm exactly-once + no second audit. |
| Open-visit lock + status assertion | yes | `FOR UPDATE` + `status='open'`; reception & event paths reject `payment_pending`/`settled`; no-visit surfaced (D-4). |
| Amount snapshotting at post | yes | Amount = catalog `price_gel × quantity` at post; later catalog edit does not re-price; DB `amount_gel > 0` CHECK. |
| Operator-only guard; RLS on `line_items` | yes | `@Roles('reception_admin','admin')` + fail-closed `RolesGuard`; RLS mother-own-read / operator-read / no client write. |
| `AUDIT_LOG line_item.posted` per charge (§M+2) | yes | Exactly one audit per genuine post (operator actor / null system actor); none on de-dupe no-op. |

**5 / 5 controls verified.**

## Residual Risk

- **TV-9 forged event amount (accepted, low, v1).** Event amounts are computed by the producers
  (scheduling/childcare) and delivered over the in-process monolith seam — there is no client HTTP
  path to inject or alter an event amount in this story. This is the intended v1 trust boundary
  per tech.md ("Wave 2 external bus must sign/validate"). Acceptable for v1: no external, unsigned
  ingress exists yet. Revisit when the event bus is externalized.
- All other threat vectors are fully mitigated at the app and/or data layer (defence in depth).

## Decisions Log

- **2026-07-02 — Round 0 (initial review). Verdict: CLEAN.** All 5 required controls verified; all
  10 threat vectors exercised and refuted (TV-9 accepted as a documented in-process v1 trust
  boundary with no client-reachable path). Backend enforcement is the authority; the FE client
  (`line-items.ts`) is a correct thin binding that never sends a price and routes denials through
  `authzFetch` (401/403 redirect, no data painted). No confirmed findings → merge not blocked by
  security. Frontend PR #71 to be merged by the Security agent on the clean pass.
