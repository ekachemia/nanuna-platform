---
status: authored
authored_at: 2026-06-26
---

# PRD — Nanuna

> Authored by the PRD agent at project inception via `/sdlc-prd`. Read-only to all other agents.
> Next step: `/sdlc-epic` derives epics and their stories top-down from the capabilities below.

---

## Problem

Mothers of young children effectively lose access to beauty, wellness, and a moment to
themselves — not because they don't want it, but because there is nowhere to *go* with the
child. The status-quo workaround is to leave the child with family, hire a babysitter, rush
appointments, or simply skip self-care entirely.

Nanuna is a physical beauty & wellness destination in central Tbilisi where mothers receive
hair, nail, facial, and wellness treatments while a dedicated, trained caregiver (a **Nanuna**)
looks after the child in the same building, plus a rooftop café. Everything is glued together
by a web app.

**What "done" looks like:** a mother books a treatment, arrives, hands her child to a trusted
caregiver, enjoys her service and the café, and pays for everything seamlessly through one
app — with the child's care metered by time and the child only ever released back to her.

## Target users and roles

| Side | Role | Primary action | Pays? |
|---|---|---|---|
| Customer | **Mother** | Creates an account + child profile(s), books services, arrives & opens a visit, pays via wallet | **Yes** — pay-per-use wallet (services + metered childcare + café + retail) |
| Staff | **Reception / Admin** | Books/edits appointments + walk-ins, checks children in/out, assigns Nanunas, posts café & retail charges, reconciles payments | No (operator) |
| Staff | **Nanuna (caregiver)** | Sees assigned children + allergies/special needs, logs check-in/out & activities | No (operator) |
| Subject | **Child** | *Not a user* — has a mother-owned profile; subject of custody + childcare metering | No |

Service providers (stylists, nail techs, estheticians, wellness practitioners) and café staff
have **no self-service logins in v1** — reception/admin acts on their behalf (manages their
schedules, marks services done, posts café/retail charges).

## Value proposition

The **wedge** is childcare: it is what gets a mother through the door at all. The **prize** is
that once she is in, she consumes high-margin services, café, and retail on a single
frictionless tab, and returns regularly because nowhere else lets her do this.

**Single most important design fact:** *The **visit** is the spine.* When a mother arrives, one
open visit accumulates every line item — services, **per-hour metered childcare** (derived from
custody check-in/out timestamps), café, and retail — and settles atomically to her card-on-file
wallet. A child is always in exactly one custody state (checked-in to a named Nanuna, or
released to the **registered mother only**), and that custody record is simultaneously the
**safety chain of custody** and the **childcare billing meter**.

## Scope and boundaries

### In scope — v1

Web app (responsive), Georgian + English:

- Mother self-service: account, child profile(s) (allergies, special needs, preferences), card-on-file wallet
- Service catalog + booking for hair, nail, facial, wellness — **appointments and walk-ins**, with provider/room availability management
- Reception/admin console for the full operational loop
- Nanuna caregiver dashboard (assigned children, allergies/special needs, activity logging)
- Child check-in/out with **mother-only release** and a complete custody log
- **Per-hour metered childcare** billing derived from custody timestamps
- Unified **visit tab** covering services + childcare + café + retail
- Card-on-file **wallet** with auto-charge on visit close; payment reconciliation
- Basic notifications

### Out of scope — v1

- **Live video monitoring** of the child — deferred (parents are on-site in the same building)
- **Native mobile apps** — web first; mobile is a planned fast-follow, so v1 is built **API-first** so a native app can reuse the backend
- **Multi-location** — single Tbilisi flagship; data is not location-scoped in v1 (a second site later requires a scoping migration)
- **Service-provider & café-staff self-service logins** — reception/admin acts on their behalf
- **Memberships / subscriptions / prepaid packages** — pay-per-use only in v1
- **Delegated-guardian pickup** — mother-only release in v1
- **Russian language**, loyalty/referral programs, and marketing automation

## Success metrics

### Leading indicators
- Self-service booking rate — % of bookings made by mothers in the app vs. booked by reception
- Wallet attach rate — % of mothers with a card on file
- Childcare utilization — average child check-in → check-out duration per visit

### Lagging indicators
- Repeat-visit rate / monthly active mothers
- Revenue per visit (blended services + metered childcare + café + retail)

### Technical health
- Wallet auto-charge success rate
- Booking double-book rate (target ~0 — no two bookings on the same provider/room/slot)
- Custody-log integrity — every check-in has a matching check-out; no orphaned custody records

## High-level capabilities

Named functional building blocks (each: the role that performs it → the state it changes).
Epics derive from these (`derived_from: <capability>`).

- **C1 — Accounts & identity** — *mother* (email/password signup + verification, login) and *reception_admin* (staff/role provisioning); changes `USERS`/auth state.
- **C2 — Child profile management** — *mother* (and *reception_admin* on her behalf) creates/edits a child profile (DOB, allergies/medical, special needs, photo); changes `CHILDREN`.
- **C3 — Service catalog & resources** — *reception_admin* maintains treatments, providers, rooms; changes `SERVICES`/`PROVIDERS`/`ROOMS`.
- **C4 — Booking (appointments + walk-ins)** — *mother* / *reception_admin* book services under provider/room availability; changes `BOOKINGS`.
- **C5 — Visit lifecycle** — *reception_admin* opens (on arrival) and closes (at departure) the single open visit; changes `VISITS`.
- **C6 — Child custody & care** — *reception_admin*/*nanuna* check a child in, assign a Nanuna (ratio-capped), and release to the registered mother only; changes `CUSTODY_RECORDS`.
- **C7 — Metered childcare billing** — *system*/*reception_admin* meters per-child time (30-min round-up, 30-min min) into a charge; changes `LINE_ITEMS` (childcare).
- **C8 — Café & retail charges** — *reception_admin* posts café/retail items to the open tab; changes `CATALOG_ITEMS`/`LINE_ITEMS` (cafe/retail).
- **C9 — Wallet & settlement** — *mother* adds card-on-file; *reception_admin* closes the visit; *system* auto-charges exactly-once (retry-then-flag); changes `WALLETS`/`PAYMENTS`/`VISITS`.
- **C10 — Refunds & voids** — *reception_admin*/admin voids line items pre-settlement and refunds post-settlement; changes `LINE_ITEMS`/`REFUNDS`.
- **C11 — Caregiver dashboard** — *nanuna* views assigned children with allergies/special needs and logs activity; reads `CHILDREN`/`CUSTODY_RECORDS`.
- **C12 — Transactional email** — *system* sends verification, booking confirmation, and settlement-receipt emails; changes `NOTIFICATIONS`.

> Cross-cutting (woven into every relevant story, not a standalone capability): **audit logging** (`AUDIT_LOG`, §M+2) and **tenant scoping** (`mother_id` spine, §3).

## Constraints

- **Compliance:** none confirmed yet — **but** children's health/allergy data and card data are inherently sensitive. Childcare licensing/safeguarding rules and Georgia's *Law on Personal Data Protection* should be confirmed with counsel before launch. Treat as an open constraint, not "none."
- **Geography/language:** Tbilisi, Georgia; the web app must support **Georgian and English** in v1.
- **Accessibility:** target **WCAG AA** for the web app.
- **Data residency:** TBD — revisit once the payment processor and hosting are chosen.
- **Scalability targets:** single physical location, modest concurrent load (one site's worth of mothers, children, and staff).

## Stack constraints

The stack decision itself happens in the dedicated `/sdlc-stack` step. Mandates and preferences
to honor there:

- **Language/framework mandates:** none — but **build API-first** (clean backend API) because a native mobile app is a planned fast-follow that must reuse the v1 backend.
- **Third-party services already decided:** none. The **payment processor is undecided** — resolve via `/sdlc-research` then `/sdlc-stack`. Verify GEL support and Georgia-based-business eligibility; prefer a **tokenizing, PCI-compliant** processor so card data never touches Nanuna's servers.
- **Infrastructure mandates:** none.
- **Performance/latency SLAs:** none specified beyond a responsive web experience.
- **Existing codebases to integrate:** none — greenfield.

## Decisions log

| Fork | Chosen | Rationale | Rejected alternatives |
|---|---|---|---|
| Location architecture | **Single flagship, web-first** | One Tbilisi site at launch; mobile app later. Keep v1 lean; not location-scoped yet. | Multi-location-ready (premature for one site) |
| Live video monitoring | **Deferred entirely** | Parents are on-site in the same building, so real-time video is low-value vs. high infra/privacy cost in v1. | v1 must-have; v1 lite (status + photos) |
| Payment / revenue model | **Pay-per-service wallet** | Card on file with auto-charge matches the "automatically tracked and paid" pitch. | Membership/subscription; prepaid packages; hybrid |
| Billing scope | **Everything + retail** | One in-app tab for services + childcare + café + retail realizes the seamless single-tab vision. | Services+childcare only; services+childcare+café |
| Staff logins in v1 | **Reception/admin + Nanunas** | Reception runs the operational loop and acts for providers/café; Nanunas need child info. | Adding provider & café-staff self-service logins |
| Childcare pricing | **Per-hour (metered)** | Bill by checked-in time; custody timestamps drive the charge. | Flat session fee; free/included-with-service |
| Booking model | **Appointments + walk-ins** | Support both pre-booked and on-arrival demand. | Appointment-only; walk-in-only |
| Child release model | **Mother-only release** | Strong, simple safety guarantee for v1; only the registered mother drops off/picks up. | Strict authorized-guardian release; basic log |
| Languages | **Georgian + English** | Local audience plus expat/international mothers. | Adding Russian (deferred) |
| Payment processor | **Undecided — research later** | No mandate yet; defer to `/sdlc-research` + `/sdlc-stack`. | Georgian bank gateway; Stripe |
| Compliance posture | **None confirmed; flagged as open** | No specific mandate identified, but the domain is inherently sensitive (children's health data, payments). | Declaring specific mandates prematurely |
