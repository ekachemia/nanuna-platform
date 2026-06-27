---
story_id: us_void_line_item
status: draft
author: tech-architect
created: 2026-06-26
services:
  - billing
sensitivity: true
verdict: ready
complexity: small
services_modified: [billing]
services_read: [scheduling, childcare, identity]
service_description_review_needed: yes
---

# Tech Design — Void a line item pre-settlement

## Summary

A void is the **pre-settlement** correction: `reception_admin` removes a mistaken/cancelled charge
from the tab **while the visit is `open`** by setting `voided_at`/`voided_by` and a **required
reason** — a **soft mark, never a delete** (D-2), so the row stays on the tab and in the audit trail
(§9/§10/§M+2). The excluded-from-total guarantee is already wired: `us_close_visit` sums only
`voided_at IS NULL` rows, so voiding here simply removes the item from that sum (AC-1). Three rules
shape the design: **(1) reason required** — an empty/whitespace reason is rejected with no change
(AC-2/EDGE-3); **(2) pre-settlement only** — voiding a `settled`/`payment_pending` visit's item is
rejected (post-settlement corrections are refunds in payments, `us_refund`) (AC-3/EDGE-1); and
**(3) idempotent void** — a conditional update `WHERE voided_at IS NULL` means a re-void / concurrent
double-void is a clean no-op that preserves the original void metadata and writes no second audit
event (AC-5/EDGE-4). Every void is audited before/after as a money change (§M+2, AC-4). Sensitivity =
true: it mutates money on the tab.

## Proposed Approach

- **NestJS `billing` module** exposes `POST /v1/billing/line-items/:id/void` (already declared in the
  billing service doc). A role guard admits only `reception_admin`/`admin` (§3, AC-5); `voided_by`
  comes from the session.
- **Request body:** `reason` (required, trimmed, non-empty). Zod rejects blank/whitespace before any
  DB work (AC-2/EDGE-3).
- **Void runs in one transaction:**
  1. Load the `line_items` row and its parent `visits` row `FOR UPDATE`.
  2. **Pre-settlement gate (AC-3/EDGE-1):** assert the parent visit is `status='open'`. If it is
     `settled`/`payment_pending`, reject `409 visit_settled` ("corrections are refunds — see
     `us_refund`"); the line item is unchanged. This re-check inside the txn closes the race with
     `us_close_visit` (EDGE-1).
  3. **Idempotent conditional update (AC-5/EDGE-4):**
     `UPDATE line_items SET voided_at=now(), voided_by=:actor, void_reason=:reason WHERE id=:id AND
     voided_at IS NULL RETURNING *;`
     - If a row is returned → first void → write `AUDIT_LOG line_item.voided` with **before** (live
       charge) / **after** (voided + reason + actor) (§M+2, AC-4); emit `billing.line_item.voided`.
     - If **0 rows** updated → already voided → idempotent no-op: do not overwrite the original
       `voided_at`/`voided_by`/`void_reason`, do not write a second audit event, do not emit a second
       event (AC-5/EDGE-4). Respond with the existing voided row.
- **Excluded from total:** no recomputation here — `us_close_visit` sums only `voided_at IS NULL`
  rows, so the void takes effect at close automatically (AC-1). The tab's running total display
  reflects it immediately by re-querying non-voided rows.
- **Any type voidable (EDGE-2):** a void may target `service`/`childcare` line items too; voiding the
  **billing** line item does **not** un-render the booking or reopen the custody record — it only
  removes the charge from the tab. No cross-service write occurs.
- **Schema:** adds a `void_reason` column to `line_items` (the table is created in `us_post_charges`;
  `voided_at`/`voided_by` already exist there). Drizzle emits the column migration.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// POST /v1/billing/line-items/:id/void  — void a line item pre-settlement
export const VoidLineItemRequest = z.object({
  reason: z.string().trim().min(1), // required; blank/whitespace rejected (AC-2)
});
export type VoidLineItemRequest = z.infer<typeof VoidLineItemRequest>;

export interface VoidLineItemResponse {
  lineItem: LineItemDto;      // now voided (voidedAt/voidedBy/reason set)
  voided: boolean;            // true on a real void; false on an idempotent no-op (already voided)
}

// LineItemDto extends the us_post_charges shape with the reason
export interface LineItemDto {
  id: string;
  visitId: string;
  type: 'service' | 'childcare' | 'cafe' | 'retail';
  sourceRef: string;
  description: string;
  quantity: number;
  amountGel: number;          // tetri
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  createdAt: string;
}

// Event published on a real void (not on the idempotent no-op)
export interface BillingLineItemVoidedEvent {
  type: 'billing.line_item.voided';
  visitId: string;
  lineItemId: string;
  voidedBy: string;
  reason: string;
}
```

### Invariants

- A void requires a **non-empty (trimmed) reason**; otherwise rejected with no change and no audit
  (AC-2, EDGE-3).
- A void is allowed **only while the parent visit is `status='open'`** (pre-settlement); a
  settled/payment_pending visit's items cannot be voided — that's a refund (`us_refund`) (AC-3,
  EDGE-1).
- A void is a **soft mark** (`voided_at`/`voided_by`/`void_reason`), never a delete; the row stays
  visible on the tab and in audit (D-2).
- Voided items are **excluded from `VISITS.total_gel`** (the close sum filters `voided_at IS NULL`)
  (AC-1).
- Void is **idempotent**: a conditional `WHERE voided_at IS NULL` update means re-void / concurrent
  double-void is a no-op preserving the original metadata, no second audit event (AC-5, EDGE-4).
- Voiding a `service`/`childcare` line item does **not** un-render the booking or reopen the custody
  record — no cross-service write (EDGE-2).
- Operator-only (`reception_admin`/`admin`); `voided_by` from session (§3, AC-5).
- Every successful void writes `AUDIT_LOG line_item.voided` with before/after (§M+2, AC-4).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.line_items` | modify (add column) | add `void_reason`; `voided_at`/`voided_by` already exist (`us_post_charges`). |
| `public.visits` | read (lock) | `FOR UPDATE` + `status='open'` assertion (pre-settlement gate). |
| `public.audit_log` | append | `line_item.voided` with before/after. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| line_items | void_reason | text | yes | — | required at void time (CHECK at app layer); NULL while not voided |

### Indexes
_None new._ This story reuses the `(visit_id) WHERE voided_at IS NULL` partial index from
`us_post_charges` (the non-voided set for the tab/total). No additional index is needed for the
single-row void.

### Migration steps

1. `ALTER TABLE public.line_items ADD COLUMN void_reason text;` — reversible: `DROP COLUMN void_reason`.
2. (Optional integrity) `ALTER TABLE public.line_items ADD CONSTRAINT line_items_void_reason_ck CHECK (voided_at IS NULL OR void_reason IS NOT NULL);` — a voided row must carry a reason — reversible: `DROP CONSTRAINT`.

## Test Charter

### Happy path
- Void a non-voided line item on an `open` visit with a reason ⇒ `voided_at`/`voided_by`/`void_reason` set, `AUDIT_LOG line_item.voided` (before/after) written, `billing.line_item.voided` emitted, row stays visible as voided. (AC-1, AC-4)
- The voided item is excluded from `VISITS.total_gel` at close (`us_close_visit` sums only non-voided). (AC-1)
- Void a `service` or `childcare` line item ⇒ the charge is removed from the tab; the booking/custody record is unaffected (no cross-service write). (EDGE-2)

### Boundary / edge cases
- Re-void an already-voided item ⇒ idempotent no-op: original `voided_at`/`voided_by`/`void_reason` preserved, no second audit event, no second emission. (AC-5, EDGE-4)
- Void with a single-character reason passes; the reason is captured in audit. (AC-2)

### Failure modes
- Void with an **empty or whitespace-only** reason ⇒ rejected (Zod), no `voided_at` set, no audit event. (AC-2, EDGE-3)
- Void an item on a `settled`/`payment_pending` visit ⇒ `409 visit_settled` ("use refund"), item unchanged. (AC-3, EDGE-1)
- Non-operator (`mother`/`nanuna`) void ⇒ `403`, no change. (AC-5)
- **Void races with visit close** (a void submitted as `us_close_visit` finalizes) ⇒ if the visit moved out of `open`, the void is rejected (`409 visit_settled`); it never lands on a finalized tab. — covered by the in-txn `FOR UPDATE` + status re-check (EDGE-1).
- **Concurrent double-void of the same item** ⇒ the conditional `WHERE voided_at IS NULL` update lets exactly one succeed; the other no-ops, original metadata preserved, audit written once. — **concurrency test with real parallel transactions** (EDGE-4, AC-5). See `writing-concurrency-tests`.

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| line_items + visits (`us_post_charges`/`us_open_visit`) | real (shared DB) | the void target + pre-settlement gate (AC-1, AC-3) |
| us_close_visit (total exclusion) | real | voided item excluded from the close sum (AC-1) |
| identity (operator role) | real | role guard (AC-5) |
| Event bus (`billing.line_item.voided`) | stub / capture | emitted once on real void, not on no-op |
| AUDIT_LOG | real | one `line_item.voided` (before/after) per real void; none on no-op/reject |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Money on the tab (a void removes a charge — a fraud/error surface); audit integrity; operator
  authorization; the pre/post-settlement boundary.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Unauthorized / unreasoned void hiding revenue | med | high | Operator-only guard; **reason required**; full before/after audit (§3, AC-2, AC-4, §M+2); see `writing-audit-logs` |
| Voiding after settlement (bypassing the refund/audit path) | low | high | In-txn `status='open'` gate; reject settled/payment_pending → refund path (AC-3, EDGE-1) |
| Double-void corrupting void metadata / audit noise | med | med | Conditional `WHERE voided_at IS NULL` idempotency; single audit event (AC-5, EDGE-4) |
| Void landing on a tab being closed (race) | med | med | `FOR UPDATE` on visit + status re-check inside the txn (EDGE-1) |
| Voiding to silently reverse a service/childcare obligation | low | med | Void removes only the billing charge; no cross-service write; audited (EDGE-2) |
| Mother voiding her own charges | low | med | Mothers cannot void (operator-only); RLS read-only for mother |

### Controls required
- Operator-only role guard; `voided_by` from session.
- Required non-empty reason (Zod + optional DB CHECK).
- In-transaction pre-settlement gate (`status='open'`).
- Idempotent conditional update.
- `AUDIT_LOG line_item.voided` (before/after) on every real void (§M+2).

## Risks

### RISK-1 (low): Audit completeness for a money-reversal action
A void removes money from the tab and is a prime fraud/error surface, so the before/after audit is
load-bearing. Blast radius: weak audit ⇒ undetectable revenue manipulation. Mitigation: mandatory
before/after with reason + actor (AC-4, §M+2); Security stage exercises unauthorized/unreasoned void
attempts. Per ground rule, follow `writing-audit-logs`.

### RISK-2 (low): `void_reason` lives on `line_items` rather than a separate void record
We store the reason inline. Blast radius: only one void per row (correct — a row is voided once).
Mitigation: idempotency preserves the single first reason; the audit log carries the full event trail
if more history is ever needed.

## Non-Functional Requirements
- **NFR-1**: Void endpoint p95 < 300ms (single conditional update + audit).
- **NFR-2**: Idempotent under concurrent double-void (exactly one effective void, one audit event).

## Dependencies
- **DEP-1**: `line_items` (`us_post_charges`) with `voided_at`/`voided_by`, and `visits`
  (`us_open_visit`) exist.
- **DEP-2**: `AUDIT_LOG` + `public.users` role for the guard.
- **DEP-3**: `us_close_visit` sums only `voided_at IS NULL` (the exclusion contract this story relies on).

## Decisions Log

### D-1: Corrections before settlement are voids; after settlement they are refunds
**Chosen: pre-settlement void here; post-settlement refund in payments (spec D-1, §9/§10)**
Rationale (per locked product decision): the settlement boundary splits corrections; voids keep tab math in billing, refunds (card reversals) live in payments.
Considered and rejected: one unified "reverse charge" path — collapses the billing/payments boundary.

### D-2: Void is a soft mark with required reason, not a delete
**Chosen: set `voided_at`/`voided_by`/`void_reason`; exclude from total; keep the row (spec D-2, §M+2)**
Rationale (per locked product decision): a void changes money and must leave a before/after audit trail; deleting the row erases correction history.
Considered and rejected: hard-delete (loses auditability); void without a reason (weakens the audit trail for a money change).

### D-3: Void is idempotent
**Chosen: re-voiding an already-voided item is a no-op via conditional `WHERE voided_at IS NULL` (spec D-3, AC-5)**
Rationale: protects original void metadata under double-click/concurrency and avoids duplicate audit noise.
Considered and rejected: overwrite void metadata on re-void — loses the true first-void actor/time/reason.

### D-4: Money stored as integer minor units (tetri)
**Chosen: amounts already in tetri on `line_items` (architecture decision, §M+1)**
Rationale: void doesn't change amounts, but the exclusion-from-total math stays integer-exact.
Considered and rejected: float GEL — error-prone money math.

## Challenges back to BA
(none — verdict: ready. Spec Q-1 (free-text vs picklist reason) is a UX choice captured in `ux.md`
(free-text used); Q-2 (roles beyond reception) deferred — v1 scopes void to `reception_admin`/`admin`
per §3.)
