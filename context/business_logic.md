# business_logic.md — Nanuna

> The deep domain doc every SDLC agent loads on every run. Agents cite sections **by number**
> ("§7 says…"); keep numbering stable — append new sections rather than renumbering old ones.
> `<!-- human-only -->` and append-only conventions apply once the pipeline is running.
>
> **Open decisions** (not yet finalized — flagged inline as **OPEN**): the **payment processor** (§M+4, Wave 2).
> *(Resolved: Nanuna-to-child ratio cap = **2** (§7); cancellation window = **24h**, fee = **50% of the
> service price** (§5); childcare rate default **₾20/child-hour**, configurable (§8/§M+1); child-in-care
> **blocks visit close** (§10); MVP has **no in-app payment** — visit total is calculated and the visit is
> **marked paid** by the mother or reception → `settled` (§10).)*

---

## §1 — Overview & positioning

Nanuna is a single-location (Tbilisi flagship) beauty & wellness destination for mothers, with
built-in childcare and a rooftop café, operated through a **web app** (native mobile to follow;
v1 is built **API-first** so the future app reuses the backend). A mother receives hair, nail,
facial, and wellness treatments while a trained caregiver (a *Nanuna*) supervises her child in
the same building.

**The single most important design fact — the *visit* is the spine.** One open **VISIT** per
mother per arrival accumulates every line item (services, **per-hour metered childcare**, café,
retail) and settles atomically to her card-on-file **wallet** at close. A child is always in
exactly one custody state (checked-in to a named Nanuna, or released to the **registered mother
only**); that custody record is *both* the safety chain of custody *and* the childcare billing
meter. Everything else in the schema follows from this.

## §2 — Glossary

- **Mother** — the customer and payer; owns her account, her child profiles, and her wallet. Self-service web user.
- **Reception / Admin** (`reception_admin`) — operator role that books, checks children in/out, assigns Nanunas, posts café/retail charges, opens/closes visits, and reconciles payments. Acts on behalf of service providers and café staff (who have no logins in v1).
- **Nanuna** (`nanuna`) — a trained caregiver employed by the venue; supervises checked-in children; logs check-in/out and activities.
- **Child** — a minor with a mother-owned profile (name, DOB, allergies/medical notes, special needs/preferences, photo); not a system user.
- **Visit** — the per-arrival container that accrues all line items for one mother and settles to her wallet. At most one **open** visit per mother at a time.
- **Custody record** — the open/closed record of a child in care: check-in time, assigned Nanuna, check-out time. Drives both safety and childcare billing.
- **Mother-only release** — v1 rule: a child may be released only to the registered mother.
- **Service** — a bookable treatment (hair, nail, facial, wellness) delivered by a provider in a room. Duration is set per booking (variable).
- **Appointment** — a pre-booked service for a future time. **Walk-in** — a service requested on arrival.
- **Wallet** — the mother's tokenized card-on-file, used for auto-charge at visit close.
- **Line item** — an individual charge on a visit; `type ∈ {service, childcare, cafe, retail}`.
- **Settlement** — closing a visit and auto-charging the wallet for the total tab.

## §3 — Roles & multi-tenancy

- **Canonical roles (v1):** `mother` (customer, self-service), `reception_admin` (operator backbone), `nanuna` (caregiver), and `admin` (elevated reception_admin: provisions staff accounts, issues refunds). Service providers and café staff have **no logins in v1** — `reception_admin` acts for them. The epic-curator and BA classify every story onto one of these roles. *(Note: `admin` added 2026-06-26 during tech design to back `us_staff_accounts`/`us_refund`; role enum is `{mother, reception_admin, nanuna, admin}`.)*
- **Tenancy spine:** v1 is a **single location**, so there is **no `location_id` scope yet**. The ownership spine is **`mother_id`** — a mother's children, visits, wallet, line items, and custody records all belong to her. **Every query that reads a mother's own data must scope by the authenticated mother's id** (derived from the session, never client input). Operator roles (`reception_admin`, `nanuna`) are explicitly authorized to read across mothers within their duties (e.g. reception sees today's visits; a Nanuna sees her assigned children only). A future second location will require introducing `location_id` scoping — a planned migration, **out of scope for v1**.

## §4 — Onboarding & profiles  *(Phase)*

**Mother signup:** **email + password**, with an **email-verification link**; an account is
usable once verified. The mother then adds **card-on-file** (see §M+1 / Payments) to create her
wallet.

**Child profiles** (owned by the mother, one mother → many children). Captured in v1:
- **Name & date of birth** (DOB; may inform future ratio/room rules)
- **Allergies & medical notes** — safety-critical; surfaced to the assigned Nanuna
- **Special needs & preferences** — routines, comfort items, care preferences
- **Photo** — to help caregivers identify the child

Allergies/medical notes, special needs, and photos are **sensitive personal data** (a child's
health data). Edits are audited (§M+2); display is restricted to the mother and authorized
operators (the assigned Nanuna + reception). `reception_admin` may create/edit a profile on a
mother's behalf at the desk.

## §5 — Booking  *(Phase)*

A **service** is booked by the mother (self-service) or by `reception_admin`, as either an
**appointment** (future slot) or a **walk-in** (on arrival), against **provider** and **room**
availability. **Service durations are variable / open-ended** — the booker sets the time window;
the catalog may carry a default duration as a hint but does not fix the slot.

- **Availability / conflict rule:** no two bookings may overlap on the same **provider** or the
  same **room** for overlapping time windows (the no-double-book golden race, §M+3.1).
- **Booking lifecycle:** `booked → in_progress → done`, with `cancelled` and `no_show` as
  terminal exits. A walk-in is created already at/near `in_progress`.
- **Cancellation / no-show:** **free cancellation up to 24h before the appointment; later
  cancellation or a no-show incurs a fee of 50% of the booked service price**, added as a line item
  on the visit (collected at settlement; MVP = desk).
- **Childcare is optional per visit:** a mother may visit for services/café with **no child in
  care**, or with a child in care; the visit model works either way.

## §6 — Arrival & visit open  *(Phase)*

On arrival, **`reception_admin` explicitly opens a VISIT** for the mother. The visit is the
single container that all of the day's line items attach to (services, metered childcare, café,
retail). **Invariant:** a mother has **at most one open visit at a time** (§M+3.2); reception
attaches new activity to the existing open visit rather than opening a second.

## §7 — Child custody (check-in / care / release)  *(Phase)*

`reception_admin` or `nanuna` **checks a child in**, opening a **custody record** and assigning a
**Nanuna**. Care is supervised; the child is **released only to the registered mother**
(§M+3.5). Each event (check-in, assignment, release) is logged with who/which child/which
Nanuna/when (§M+2).

- **Ratio cap:** the system **enforces** a maximum of **2 children per Nanuna** (1:2,
  configurable) — assigning a child to a Nanuna already at capacity is **blocked** (a real
  concurrency check, §M+3.3 / §M+3.6). **Assignment auto-selects** the next under-capacity Nanuna.
- **Multiple children:** a mother may have several children in care simultaneously; **each child
  has its own custody record** and meters independently.
- **What a Nanuna sees:** only her **assigned** children, with their allergies/medical notes and
  special needs/preferences — scoped strictly to her assignments.

## §8 — Metered childcare billing  *(Phase)*

Childcare is billed **per hour, metered from the custody check-in/out timestamps**, and added as
a **childcare** line item on the open visit at release (or at visit close).

- **Increment:** rounded **up to the next 30 minutes** (e.g. 1h05m → 1.5h).
- **Minimum charge:** **30 minutes** per custody record, even if the actual time is shorter.
- **Per child:** **each child meters and bills independently** (per child, per hour). Two
  children for one hour = two child-hours.
- The hourly **rate** is a priced value (see §M+1). Metered time is computed **once** from the
  authoritative check-in/out timestamps (§M+3.4).

## §9 — Café & retail charges  *(Phase)*

`reception_admin` posts **café** orders and **retail** product sales to the mother's open visit
tab as `cafe` / `retail` line items, priced from a catalog of café/retail items. (Café staff
have no logins in v1 — reception posts on their behalf.) Corrections before settlement are voids
(see §10 / §M+2).

## §10 — Settlement  *(Phase)*

When the mother is leaving, **`reception_admin` closes the visit**, which finalizes the tab; the
total is then **paid** and the visit becomes `settled`.

- **Payment model by release wave:**
  - **MVP — desk payment.** There is no in-app charge. The mother pays at the desk (cash/card on the
    venue's own terminal). The visit is then **marked paid** — by **either the mother (in her app) or
    `reception_admin` (at the desk)** — which records `payment_method = 'desk'` + `settled_by`
    (whoever marked it) + `settled_at` and moves the visit `closed → settled`, emitting
    `billing.visit.settled`. Everything is still **calculated** in-app (the full itemized VAT-inclusive
    tab); only the money movement is out-of-app.
  - **Wave 2 — in-app wallet.** Close triggers an exactly-once auto-charge of the card-on-file
    (`payment_method = 'wallet'`), emitting the same `billing.visit.settled` on success. The desk
    mark-paid path remains as a fallback (`payment_pending` → manual).
- **Visit status:** `open → closed` (tab finalized) `→ settled` (paid, by desk mark-paid in MVP or
  wallet auto-charge in Wave 2).
- **Close is blocked while any child is still in care** — every custody record on the visit must be
  released (child checked out) before the visit can close. Safety release stays an explicit act.

- **Tax:** prices are **VAT-inclusive** (Georgia standard rate); **no tips** in v1.
- **Charge-failure handling:** the system **auto-retries** the charge a few times; if it still
  fails, the visit is marked **`payment_pending`** and surfaced to reception to resolve
  (alternate card / manual handling). Payment failure does **not** block child release (safety
  is never gated on billing).
- **Exactly-once:** the wallet is charged **exactly once per visit** even under retries
  (idempotency keyed on the visit, §M+3.4).
- **Voids & refunds:** `reception_admin` may **void/correct line items before settlement**;
  **after settlement, `reception_admin`/admin may issue a refund** to the card. Both are audited.
- **Receipt:** an email receipt is sent on successful settlement (§M+4).

## §M — Entities & schema

UPPERCASE table names; agents cite them verbatim. Currency travels with every money column
(GEL). `.status` columns and their legal transitions are the state machines.

- **USERS** — auth + role. `id`, `email` (unique), `password_hash`, `email_verified_at`, `role ∈ {mother, reception_admin, nanuna}`, timestamps. The `mother_id` tenancy spine references `USERS.id` where `role = mother`.
- **CHILDREN** — owned by a mother. `id`, `mother_id` → USERS, `name`, `date_of_birth`, `allergies` *(sensitive)*, `medical_notes` *(sensitive)*, `special_needs`, `preferences`, `photo_url` *(sensitive)*, timestamps.
- **SERVICES** — treatment catalog. `id`, `name`, `category ∈ {hair, nail, facial, wellness}`, `default_duration_min` (hint only), `price_gel`, `active`.
- **PROVIDERS** — bookable staff resources (no logins in v1). `id`, `name`, `category`, `active`.
- **ROOMS** — bookable space resources. `id`, `name`, `active`.
- **BOOKINGS** — `id`, `mother_id` → USERS, `service_id` → SERVICES, `provider_id` → PROVIDERS, `room_id` → ROOMS, `visit_id` → VISITS (nullable until arrival), `type ∈ {appointment, walk_in}`, `start_at`, `end_at`, `status ∈ {booked, in_progress, done, cancelled, no_show}`, `cancellation_fee_gel` (nullable), timestamps.
- **VISITS** — the spine. `id`, `mother_id` → USERS, `status ∈ {open, payment_pending, settled}`, `opened_at`, `opened_by` → USERS, `closed_at`, `closed_by` → USERS, `total_gel`. **Partial-unique:** at most one `open` visit per `mother_id` (§M+3.2).
- **CUSTODY_RECORDS** — the childcare meter + safety chain. `id`, `child_id` → CHILDREN, `mother_id` → USERS (denorm for scoping), `visit_id` → VISITS, `nanuna_id` → USERS, `check_in_at`, `check_out_at` (nullable while in care), `status ∈ {in_care, released}`, `metered_minutes` (computed at release), `billed_gel`. **Constraint:** at most one `in_care` record per `child_id` (§M+3.3).
- **LINE_ITEMS** — belong to a VISIT. `id`, `visit_id` → VISITS, `type ∈ {service, childcare, cafe, retail}`, `source_ref` (booking_id / custody_id / catalog_item_id), `description`, `amount_gel`, `voided_at` (nullable), `voided_by` → USERS, timestamps.
- **CATALOG_ITEMS** — café/retail SKUs. `id`, `kind ∈ {cafe, retail}`, `name`, `price_gel`, `active`.
- **WALLETS** — tokenized card-on-file. `id`, `mother_id` → USERS (unique), `processor_token` *(sensitive — opaque token, never raw PAN)*, `card_brand`, `card_last4`, `created_at`.
- **PAYMENTS** — charge attempts at settlement. `id`, `visit_id` → VISITS, `wallet_id` → WALLETS, `amount_gel`, `status ∈ {pending, succeeded, failed}`, `attempt_count`, `idempotency_key` (unique, derived from visit), `processor_ref`, timestamps.
- **REFUNDS** — post-settlement reversals. `id`, `payment_id` → PAYMENTS, `amount_gel`, `reason`, `status ∈ {pending, succeeded, failed}`, `created_by` → USERS (reception/admin), timestamps.
- **AUDIT_LOG** — cross-cutting (see §M+2). `id`, `actor_user_id`, `action`, `entity`, `entity_id`, `before` (json), `after` (json), `created_at`.
- **NOTIFICATIONS** — sent-email log. `id`, `mother_id`, `kind`, `to_email`, `status`, `sent_at`.

## §M+1 — Money model

All money is **GEL (₾)** in v1; **currency travels with every money column**. Revenue is
**pay-per-use** — no memberships/packages in v1:

- **Services:** priced per SERVICE (`price_gel`), VAT-inclusive.
- **Childcare:** **per child, per hour**, rounded **up to 30 min**, **min 30 min** (§8). One
  hourly rate (configurable; **default ₾20/child-hour**).
- **Café / retail:** priced per CATALOG_ITEM.
- **Cancellation/no-show fee:** **50% of the booked service price** per §5, added as a line item.
- **Tax:** prices are **VAT-inclusive** (Georgia standard rate, currently 18%); not line-itemed
  separately. **No tips** in v1.
- **Settlement:** all of a visit's non-voided LINE_ITEMS sum to `VISITS.total_gel`, charged once
  to the WALLET at close (§10, §M+3.4). **Refunds** post-settlement reverse to the card.
- `<!-- human-only: fill concrete price lists, the childcare hourly rate, VAT registration
  details, and any reconciliation/payout specifics here -->`

## §M+2 — Audit requirements

Every **status, money, or permission change**, and every **security/safety event**, writes an
AUDIT_LOG entry with **before/after** state. Mandatory for Nanuna:

- **Child custody events** *(safety-critical)* — every check-in, Nanuna assignment, and release:
  who, which child, which Nanuna, when.
- **Child-profile edits** — especially allergies/medical notes/special needs.
- **Wallet/card changes** and **every PAYMENT attempt + REFUND**.
- **Booking state changes** (incl. cancellation/no-show + any fee).
- **Visit open/close** and **line-item voids**.
- **Auth events** — signup, email verification, login.

**Redaction:** sensitive child health data and card data must be redacted/tokenized in logs —
store references, never raw values. **OPEN:** retention period (revisit with §Constraints /
Georgia data-protection).

## §M+3 — Hardest edge cases ("golden" races)

Numbered so specs and tests cite each one; these run on *every* relevant story (non-skippable).

- **§M+3.1 — No double-booking.** No two BOOKINGS may overlap on the same PROVIDER or the same ROOM for overlapping time windows, even under concurrent requests.
- **§M+3.2 — Single open visit.** A mother has at most one `open` VISIT; concurrent "open visit" requests must not create duplicates (enforce with a partial-unique constraint, not just app logic).
- **§M+3.3 — Custody integrity.** A child cannot be checked in twice concurrently (at most one `in_care` CUSTODY_RECORD per child); every check-in has exactly one matching check-out; no orphaned `in_care` records.
- **§M+3.4 — Exactly-once settlement.** Visit-close auto-charge charges the WALLET exactly once even under retries (idempotency key on the visit); childcare metered minutes computed once from authoritative timestamps; webhook/charge callbacks de-duplicated.
- **§M+3.5 — Mother-only release.** A release path must verify the requester is the registered mother of the child (or an authorized operator); no path releases a child otherwise.
- **§M+3.6 — Ratio cap under concurrency.** Two simultaneous assignments to the same Nanuna must not both succeed past the configured ratio cap (§7).

## §M+4 — External integrations

- **Payment processor — UNDECIDED (v1 OPEN decision).** Must support **GEL** and **card-on-file
  tokenization** (PCI: raw card data never touches Nanuna servers — store only an opaque
  `processor_token`). Resolve via `/sdlc-research` then `/sdlc-stack`. Note the **idempotency
  strategy** (key on visit id) and how **webhooks** are validated and de-duplicated — critical
  for exactly-once settlement (§M+3.4).
- **Email (transactional) — required v1.** Email verification, booking confirmations/reminders,
  and settlement receipts. **Email is the only notification channel in v1** (no SMS / in-app
  push). Provider TBD in `/sdlc-stack`.
