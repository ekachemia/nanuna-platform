# service_mapping.md — Nanuna Services

> The master **service decomposition** — the single source of truth the SDLC agents
> (`tech-architect`, `epic-curator`) read on every run to map "this story touches table `X`" →
> "this story modifies service `Y`". **Read-only to agents** (if a story implies a new service,
> the tech-architect *escalates*, it does not invent one). Authored from the PRD + `business_logic.md`.

---

## At a glance

| # | Service | What it is | Side |
|---|---|---|---|
| 1 | **identity** | Auth + accounts for mothers and staff; roles, email verification | foundational |
| 2 | **profiles** | Child profiles (DOB, allergies/medical, special needs, photo) owned by a mother | mother / internal |
| 3 | **scheduling** | Service catalog, bookings (appointment + walk-in), provider/room availability | mother / staff |
| 4 | **childcare** | Custody records (check-in/out), Nanuna assignment + ratio cap, childcare metering | staff (Nanuna) |
| 5 | **billing** | The **visit** spine: visits, line items (service/childcare/café/retail), café/retail catalog, VAT, voids | foundational (the spine) |
| 6 | **payments** | Wallet (tokenized card-on-file), settlement charges, refunds, processor integration | mother / internal |
| 7 | **notifications** | Transactional email (verification, confirmations, receipts) | internal (leaf) |

Seven services — within the recommended 4–8. Boundaries follow the §1 design fact: **billing**
owns the visit spine that every charge accrues to; everything that *produces* a charge
(scheduling, childcare) feeds it via events.

---

## Service descriptions

### 1. identity
Owns authentication and the canonical account + role for every actor: mothers (self-service) and
staff (`reception_admin`, `nanuna`). Handles email/password signup, email verification, login,
and session issuance. It is the **foundational** service — everyone depends on it to resolve
"who is the authenticated user and what is their role." It does **not** own child profiles
(→ profiles) or wallets (→ payments).

### 2. profiles
Owns **child profiles** and the mother↔child relationship: name, DOB, allergies/medical notes,
special needs/preferences, photo. Source of truth for the **sensitive child data** that
childcare and reception read. It does **not** own custody/care state (→ childcare) — only the
durable profile. Enforces that a child belongs to exactly one mother (the `mother_id` spine).

### 3. scheduling
Owns the **service catalog** (treatments), bookable **providers** and **rooms**, and **bookings**
(appointments + walk-ins) with their lifecycle and the no-double-book availability rule. Produces
a "service rendered" signal that becomes a billing line item. It does **not** own the visit or
the money math (→ billing); it owns *when/who/where*, not *what it costs on the tab*.

### 4. childcare
Owns **custody records** — the safety chain of custody and the childcare meter. Check-in assigns
a **Nanuna** (enforcing the ratio cap), supervises, and releases **only to the registered
mother**. Computes metered minutes (30-min round-up, 30-min min, per child) at release and emits
it as a childcare charge for billing. It does **not** own child profile data (reads from
profiles) or the visit tab (→ billing).

### 5. billing
Owns the **VISIT spine** and all **LINE_ITEMS**, plus the **café/retail catalog**. A visit is the
single open container per mother that every charge (service, childcare, café, retail) accrues to;
billing finalizes the VAT-inclusive total and hands it to payments at close. Owns line-item
**voids** (pre-settlement). It does **not** move money (→ payments) — it computes *what is owed*,
payments *collects* it.

### 6. payments
Owns the **wallet** (tokenized card-on-file), **payment** attempts at settlement (exactly-once,
retry-then-flag), **refunds** (post-settlement), and the **payment-processor integration**. Card
data never lands here in raw form — only an opaque processor token. It does **not** decide the
amount (→ billing); it charges what billing finalizes.

### 7. notifications
Owns **transactional email** — the only notification channel in v1. Consumes events from other
services (verification needed, booking confirmed, visit settled) and sends/records the email. A
**leaf** service: nothing depends on it synchronously.

---

## Tables by service

**Bold** = explicit decision recorded below. *Italic* = future tables not in v1 yet.

### identity
- `USERS`

### profiles
- `CHILDREN`

### scheduling
- `SERVICES`, `PROVIDERS`, `ROOMS`, `BOOKINGS`

### childcare
- `CUSTODY_RECORDS`

### billing
- `VISITS`, `LINE_ITEMS`, `CATALOG_ITEMS`

### payments
- `WALLETS`, `PAYMENTS`, `REFUNDS`

### notifications
- `NOTIFICATIONS`

### cross-cutting
- **`AUDIT_LOG`** — written by every service for status/money/permission/safety changes (§M+2). Not owned by a single service; treated as a shared platform concern (each service appends its own entries through a common audit utility).

---

## Dependencies — who calls whom

Synchronous RPC dependencies at request time. "X → Y" means X calls Y synchronously and Y must
be available for X to handle that request.

- **Foundational:** **identity** — no inbound synchronous dependencies; every other service depends on it to authenticate the request and resolve role.
- **billing** is foundational on the data axis (the visit spine) but at request time mostly *consumes events*; scheduling and childcare reach into billing to attach line items (or emit events billing consumes — see flows).
- `profiles → identity` (a child belongs to a mother in identity).
- `scheduling → identity` (auth; bookings belong to a mother).
- `childcare → identity` (auth), `childcare → profiles` (read child + allergies/special needs), `childcare → billing` (attach childcare line item to the open visit).
- `scheduling → billing` (attach a service line item to the open visit on render).
- `billing → payments` (at visit close, charge the wallet for the total).
- `payments → identity` (wallet belongs to a mother); `payments → <processor>` (external).
- **Leaf:** **notifications** — nothing depends on it synchronously; it consumes events and sends email. The cleanest seam to extract later.

---

## Critical cross-service flows

### Flow 1: Visit settlement (the system's most important state change)
- **Trigger:** `reception_admin` closes the mother's open VISIT.
- **Within billing (single transaction):** finalize all non-voided LINE_ITEMS → compute VAT-inclusive `total_gel` → mark visit pending settlement.
- **Call to payments:** charge the WALLET for `total_gel` with an **idempotency key derived from the visit** (exactly-once, §M+3.4). On success → visit `settled`; on repeated failure → visit `payment_pending` (retry-then-flag, §10). **Child release is never gated on this.**
- **Events fanned out:** `→ notifications: visit.settled` (email receipt).
- **Design care:** idempotency key on the visit; payment-processor webhook callbacks validated + de-duplicated; settlement does not block on notifications.

### Flow 2: Child release → childcare billing
- **Trigger:** `reception_admin`/`nanuna` checks a child out (to the registered mother only, §M+3.5).
- **Within childcare (single transaction):** close the CUSTODY_RECORD → compute `metered_minutes` once from check-in/out (30-min round-up, 30-min min, per child) → `billed_gel`.
- **Events / call:** `→ billing: custody.released` → billing creates a `childcare` LINE_ITEM on the mother's open VISIT.
- **Design care:** metered time computed exactly once from authoritative timestamps; one custody record per child (§M+3.3); each child meters independently.

### Flow 3: Booking under availability (no double-book)
- **Trigger:** mother or `reception_admin` books a service (appointment or walk-in).
- **Within scheduling (single transaction):** check no overlapping BOOKING on the same PROVIDER or ROOM for the window → insert, relying on a DB-level exclusion/constraint, not app-level checks alone (§M+3.1).
- **On render (service done):** `→ billing: booking.done` → billing creates a `service` LINE_ITEM on the open VISIT.
- **Design care:** concurrent booking requests for the same provider/room/slot must not both succeed; cancellation/no-show fee (when applicable) becomes its own line item.

---

## Decisions log — where ambiguous tables landed

| Table | Goes to | Reason |
|---|---|---|
| `CHILDREN` | **profiles** (not identity) | A child is sensitive dependent data, not an auth principal; isolating it keeps identity lean and concentrates child-data protection in one bounded context. |
| `CUSTODY_RECORDS` | **childcare** (not profiles) | Custody is live care/safety + billing state, distinct from the durable profile; it has its own lifecycle and concurrency rules. |
| `CATALOG_ITEMS` (café/retail) | **billing** (not scheduling) | Café/retail are un-scheduled priced SKUs posted straight to the tab; only treatments need availability, so the treatment catalog lives in scheduling and café/retail with the tab in billing. |
| `LINE_ITEMS` | **billing** | The visit spine owns every charge regardless of which service produced it; producers (scheduling, childcare) feed line items via events/calls. |
| `WALLETS` / `PAYMENTS` / `REFUNDS` | **payments** (not billing) | Separates *what is owed* (billing) from *moving money + PCI/processor concerns* (payments), so card-data handling is isolated. |
| `AUDIT_LOG` | **cross-cutting** | Safety/money/permission auditing spans every service; modeled as a shared platform utility rather than owned by one service. |

---

## Layout note

A single `service_mapping.md` is the current source of truth. Once these 7 services stabilize,
this may be split into one file per service under `context/service_documentations/<service>.md`
(see that folder's `README.md` + `_template.md`). Agents accept either layout; the transition is
mechanical. The tech-architect will append per-service public-API/event detail to those files as
stories are designed.
