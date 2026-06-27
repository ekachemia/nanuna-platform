---
story_id: us_role_access_control
title: Role-based access control
status: needs-design
phase: "cross-cutting"
side: internal
service: identity
entities_touched: [USERS]
state_machines_touched: []
complexity: medium
created_at: 2026-06-26
epic: epic_accounts_identity
derived_from: [C1]
---

# Role-based access control

## User Story
As **the Nanuna platform**, I want every request to be authorized against the requester's role and
the `mother_id` tenant scope before any data is read or written, so that a mother sees only her own
data, a Nanuna sees only her assigned children, reception has the operator scope its duties require,
and an admin can manage staff — and so that no actor can ever reach another mother's data.

## Context & Business Value
This is the **authz spine** of the product (§3): the single enforcement contract every other story
relies on. The tenancy spine is `mother_id` (§3) — a mother's children, visits, wallet, line items,
and custody records all belong to her, and **every query that reads a mother's own data must scope
by the authenticated mother's id derived from the session, never from client input** (§3).
Because v1 stores sensitive child/health data (§4, §M+2), the key risk this story prevents is
**cross-tenant data leakage (IDOR)** — one mother (or a mis-scoped operator) reaching another's
rows. Getting this right once, centrally, is what makes every downstream story safe to build.

## Acceptance Criteria

### AC-1: A mother can read/write only her own data
**Given** an authenticated `mother`
**When** she requests any tenant-owned resource (her `CHILDREN`, `VISITS`, `CUSTODY_RECORDS`, `WALLETS`, `LINE_ITEMS`, `BOOKINGS`)
**Then** the resource is scoped by the `mother_id` derived from her session (§3), never from a client-supplied id;
**And** a request for a resource owned by a different `mother_id` is refused (not found / forbidden), with no other mother's data disclosed.

### AC-2: A nanuna can read only her assigned children
**Given** an authenticated `nanuna`
**When** she requests child data
**Then** she sees only children with an `in_care` `CUSTODY_RECORDS` row assigned to her (`nanuna_id` = her id), including the allergies/medical/special-needs needed for care (§7, §4);
**And** requests for unassigned children, or for any other tenant-owned resource outside her caregiving scope, are refused. *(Scoped strictly to her assignments, §7.)*

### AC-3: Reception_admin has operator scope across mothers per duties
**Given** an authenticated `reception_admin`
**When** they act on operator workflows (today's visits, check-in/out, posting café/retail, opening/closing visits)
**Then** they are authorized to read across mothers within those duties (§3 — operator roles read across mothers within their duties);
**And** they are **not** authorized for admin-only staff management (that requires the elevated admin, `us_staff_accounts` D-1).

### AC-4: Admin scope covers staff management
**Given** an authenticated admin (the elevated `reception_admin`, `us_staff_accounts` D-1)
**When** they access staff-management actions (create staff, change roles)
**Then** the request is authorized;
**And** the same admin is still subject to tenant scoping on any mother-owned data they touch (admin elevation grants staff management, not unrestricted tenant access).

### AC-5: Tenant scope is derived from the session, never trusted from the client
**Given** any authenticated request carrying a client-supplied `mother_id` (query param, body, or path)
**When** the request is authorized
**Then** the effective tenant scope is the `mother_id` resolved from the session/principal, and a client-supplied id that differs is ignored or rejected — it can never widen access (§3).

### AC-6: Unauthorized access is refused and audited
**Given** any request that fails the role or tenant-scope check
**When** it is evaluated
**Then** it is refused (forbidden / not-found) before any tenant data is read or written;
**And** the denied attempt is recorded as an `AUDIT_LOG` permission/security event (§M+2) so attempted cross-tenant access leaves a trail.

## Edge Cases & Negative Scenarios

### EDGE-1: IDOR via a swapped resource id
A mother requests another mother's `CHILDREN`/`VISITS`/`WALLETS` by guessing or swapping the
resource id. Every read must re-check ownership against the session-derived `mother_id`, not merely
authenticate the caller — knowing a valid id must never be sufficient to read it. *(Cross-tenant
leakage is the central risk for this story; §3 tenancy spine. None of the §M+3.1–3.6 golden races
apply here — those govern visit/custody/booking/settlement — but the same "enforce at the data
boundary, not best-effort in app code" discipline applies.)*

### EDGE-2: Operator over-reach
A `reception_admin` attempts an action outside operator duties (e.g. reading a mother's stored card
token, or staff management). Operator scope authorizes specific duties (§3), not blanket access to
every mother's sensitive data; out-of-duty actions are refused.

### EDGE-3: Nanuna querying a child after release
A `nanuna` retains read access to a child only while an `in_care` `CUSTODY_RECORDS` row assigns the
child to her; once the child is `released`, that access ends. Stale links must not expose the child.

### EDGE-4: Unauthenticated or expired session
A request with no session, or an expired/invalid one, is treated as unauthenticated and refused
before any role or tenant check runs — never defaulting to a permissive scope.

### EDGE-5: Role changed mid-session
If a staff member's `role` changes (`us_staff_accounts` AC-4) while they hold a session, the new
role must take effect on subsequent authorization decisions and not leave them with stale elevated
access. (Exact re-evaluation timing depends on the session mechanism — see Q-1.)

## Out of Scope

- **OOS-1: Authentication itself (login, session issuance, password reset)** — owned by `us_mother_login`; this story consumes the resolved principal and enforces authorization on top of it.
- **OOS-2: Staff provisioning and role assignment** — owned by `us_staff_accounts`; this story enforces who may invoke those actions, it does not implement them.
- **OOS-3: `location_id` multi-location scoping** — not in v1 (§3); the spine is `mother_id` only. A future second location is a planned migration, out of scope.
- **OOS-4: Per-field redaction policy for sensitive data in responses/logs** — the redaction rules live with §M+2 and each data-owning story; this story governs access, not field-level masking.

## Flat Screens

| Screen | Purpose |
|---|---|
| Forbidden / not-authorized notice | Shown when a request fails the role or tenant-scope check (AC-6) |
| Session-expired / re-login prompt | Shown when a request is unauthenticated or the session expired (EDGE-4) |

*(This is a cross-cutting enforcement story — it adds almost no net-new mother-facing UI; its surface
is the authorization layer applied to every other story's screens.)*

## Decisions log

### D-1: Tenant scope source
**Chosen: `mother_id` derived from the session, never from client input**

Rationale (per human): per §3, the ownership spine is `mother_id`, and every read of a mother's own
data is scoped by the authenticated mother's id resolved from the session — a client-supplied id can
never widen access. This is the core IDOR defense.

Considered and rejected:
- Trusting a `mother_id` from the request and validating it — invites IDOR if any path forgets the check.

### D-2: Role access matrix
**Chosen: mother (own data only) · nanuna (assigned children, read) · reception_admin (operator scope across today's mothers/visits per duties) · admin (staff management)**

Rationale (per human): encodes §3 and §7 — mothers are confined to their own tenant root; Nanunas
to their current assignments; reception_admin to its operator duties across mothers; the elevated
admin to staff management (`us_staff_accounts`).

Considered and rejected:
- Flat "staff = full access" — collapses the §3/§7 least-privilege distinctions and over-exposes
  sensitive child data to caregivers and the desk.

### D-3: Central enforcement as a shared contract
**Chosen: One authorization enforcement contract that other stories rely on**

Rationale (per human): this story establishes the enforcement contract every later read/write
depends on, so authorization is decided in one place rather than re-implemented (and forgotten) per
endpoint.

Considered and rejected:
- Per-endpoint ad-hoc checks only — high risk that some path omits the tenant check (IDOR).

## Open Questions for Product

- **Q-1: Authorization mechanism & session coupling.** How roles + `mother_id` are enforced in code
  (middleware, row-level security / Postgres RLS, policy layer) and how mid-session role changes
  (EDGE-5) re-evaluate is a tech decision deferred to `/sdlc-tech`; it is coupled to the session
  mechanism chosen in `us_mother_login` (its Q-1).
- **Q-2: Admin elevation modeling.** §3's role enum is {mother, reception_admin, nanuna}; the
  "admin" of AC-4 / `us_staff_accounts` D-1 is an elevation on top. Whether it is a flag or a
  distinct role affects the matrix and should be settled with `us_staff_accounts` Q-3 at `/sdlc-tech`.
- **Q-3: Audit volume for denied attempts (AC-6).** Logging every denied access could be noisy; the
  Security stage should confirm whether all denials or only suspicious patterns are audited.
