---
story_id: us_nanuna_dashboard
status: draft
author: tech-architect
created: 2026-06-26
services:
  - childcare
sensitivity: true
verdict: ready
complexity: small
services_modified: [childcare]
services_read: [profiles, identity]
service_description_review_needed: yes
---

# Tech Design — Caregiver dashboard

## Summary

The caregiver dashboard is the **read surface** over the `CUSTODY_RECORDS` that check-in created,
plus a lightweight care-activity log. Its defining property is **strict assignment scoping** (§3 /
§7): a Nanuna sees **only** the children whose current custody row has `status='in_care'` **and**
`nanuna_id = her session id`, with their sensitive `allergies`/`medical_notes`/`special_needs`/
`preferences` (AC-1/AC-2), and **no billing data whatsoever** (AC-5). Scoping is enforced at two
layers that must agree: **Postgres RLS** on `custody_records` (`nanuna_id = auth.uid() AND
status='in_care'`) and a NestJS guard/service that derives the caregiver id from the session JWT and
**never** from client input — defeating the IDOR vector (AC-3 / EDGE-3) on both the list and the
direct child-fetch. The Open Question on the activity-log entity (spec Q-2) is resolved here: a
dedicated **`CUSTODY_ACTIVITY`** table (not `AUDIT_LOG`) holds the per-child notes, because activity
entries are a queryable care feed the caregiver reads back (the recent-entries list), whereas
`AUDIT_LOG` is an append-only safety/compliance trail; each activity entry **also** writes an
`AUDIT_LOG` entry per §M+2. The dashboard is read-only over `CHILDREN` (OOS-3) and lives in the
separate caregiver app (`/caregiver`, J5), structurally free of any reception/billing surface.

## Proposed Approach

- **NestJS `childcare` module** exposes the caregiver read endpoints. `RolesGuard` admits only
  `nanuna`; the caregiver id is `auth.uid()` from the JWT (§3), never a body/query param.
- **Dashboard list (AC-1 / EDGE-1):** `GET /v1/childcare/dashboard` returns the children whose current
  `custody_records` row is `status='in_care' AND nanuna_id = <session id>`, joined to `CHILDREN` for
  name/photo/age/safety badges. Empty result ⇒ clean empty state (EDGE-1), never a fallback to other
  caregivers' children.
- **Child care card (AC-2 / AC-3 / EDGE-3 IDOR):** `GET /v1/childcare/dashboard/child/:childId`
  **re-checks** server-side that the child has a current `in_care` row assigned to this Nanuna before
  returning anything. A guessed/direct id for a non-assigned (or released) child ⇒ `403 forbidden`,
  no data rendered. The check is the same scoped predicate as the list — the id from the path is only a
  filter *within* the already-scoped set, never a way to widen it.
- **Mid-session release (EDGE-2 / EDGE-4):** because access is keyed on the *current* `in_care`
  assignment, a child released mid-session simply stops matching the predicate — drops off the list on
  refresh and any open care-card/activity action is denied ("no longer in your care"). One `in_care`
  row per child (§M+3.3) means a child appears on exactly one Nanuna's dashboard (EDGE-4).
- **Log care activity (AC-4, resolves Q-2):** `POST /v1/childcare/activity` `{childId, note}` — guarded
  by the same scoped predicate (must be her `in_care` child). Inserts a `CUSTODY_ACTIVITY` row
  `{child_id, custody_id, nanuna_id, note, created_at}` **and** writes an `AUDIT_LOG`
  `childcare.activity_logged` (§M+2). Empty note rejected (validation). `GET
  /v1/childcare/dashboard/child/:childId/activity` returns that child's recent entries (scoped) for the
  recent-entries list.
- **No billing (AC-5):** the caregiver app has no route, link, or query into `VISITS`/`LINE_ITEMS`/
  wallet; the endpoints here never join or expose money data. Enforced structurally (separate app area)
  and by RLS denying the `nanuna` role any billing-table read.
- **Drizzle** models `CUSTODY_ACTIVITY`; the RLS policies for `nanuna` on `custody_records` (read own
  `in_care`) and `custody_activity` are emitted as SQL.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// GET /v1/childcare/dashboard — the authenticated Nanuna's assigned in_care children (scoped by session)
export interface DashboardChild {
  childId: string;
  custodyId: string;
  name: string;
  ageYears: number;
  photoUrl: string | null;     // sensitive (§4)
  inCareSince: string;         // check_in_at
  safetyFlags: { hasAllergies: boolean; hasMedical: boolean; hasSpecialNeeds: boolean };
}
export interface DashboardResponse { children: DashboardChild[]; } // [] ⇒ empty state (EDGE-1)

// GET /v1/childcare/dashboard/child/:childId — care card (403 if not her current in_care child)
export interface ChildCareCard {
  childId: string;
  name: string;
  ageYears: number;
  photoUrl: string | null;
  allergies: string | null;       // sensitive child health data (§4, AC-2)
  medicalNotes: string | null;    // sensitive
  specialNeeds: string | null;
  preferences: string | null;
  inCareSince: string;
}

// POST /v1/childcare/activity — log a care activity for an assigned child (AC-4)
export const LogActivityRequest = z.object({
  childId: z.string().uuid(),
  note: z.string().trim().min(1), // empty rejected
});
export interface ActivityEntry {
  id: string; childId: string; nanunaId: string; note: string; createdAt: string;
}
// GET /v1/childcare/dashboard/child/:childId/activity — her recent entries for this child (scoped)
export interface ActivityListResponse { entries: ActivityEntry[]; }
```

### Invariants

- A Nanuna's reads are **exactly** her current `in_care` assignments — `nanuna_id = session id AND status='in_care'`; scope derived from the session, never client input (§3, AC-1/AC-3).
- The direct child-fetch and activity-write apply the **same** scoped predicate — a path/body id never widens scope (IDOR-proof, EDGE-3).
- Sensitive child data (`allergies`/`medical_notes`/`special_needs`/`preferences`/`photo_url`) is returned **only** for a held `in_care` child (§4, AC-2); access ends when the assignment ends (EDGE-2).
- A child appears on **exactly one** Nanuna's dashboard (one `in_care` row per child, §M+3.3, EDGE-4).
- **No billing/visit/money data** is ever exposed to the `nanuna` role (AC-5) — structurally and by RLS.
- Every activity entry is recorded against her id + timestamp and **audited** (§M+2, AC-4); empty notes rejected.
- Dashboard is **read-only** over `CHILDREN` (OOS-3 — no profile edits).

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.custody_activity` | add | Per-child care notes (resolves spec Q-2 — dedicated table, not AUDIT_LOG). |
| `public.custody_records` | (read) | scoped read for the dashboard/care card. |
| `public.children` | (read) | sensitive child data for the care card. |
| `public.audit_log` | (write) | `childcare.activity_logged` per entry (§M+2). |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| custody_activity | id | uuid | no | gen_random_uuid() | PK |
| custody_activity | child_id | uuid | no | — | FK → children.id |
| custody_activity | custody_id | uuid | no | — | FK → custody_records.id (the assignment it was logged under) |
| custody_activity | nanuna_id | uuid | no | — | FK → users.id; the author (= session id) |
| custody_activity | note | text | no | — | free-text; non-empty (v1; structured categories deferred, Q-1) |
| custody_activity | created_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| custody_activity | (child_id, created_at DESC) | btree | recent-entries list per child |
| custody_activity | (nanuna_id) | btree | author scoping |
| custody_records | (nanuna_id) WHERE status='in_care' | (existing/reused) | the dashboard scoped query |

### Migration steps

1. `CREATE TABLE public.custody_activity (...)` with FKs to children/custody_records/users — reversible: `DROP TABLE`.
2. `CREATE INDEX idx_activity_child_recent ON custody_activity (child_id, created_at DESC);` + `idx_activity_author ON custody_activity (nanuna_id);` — reversible: `DROP INDEX`.
3. RLS on `custody_activity`: `nanuna` may `SELECT`/`INSERT` rows where `nanuna_id = auth.uid()` and the child has a current `in_care` row assigned to her; service role bypass. — reversible: disable RLS / drop policies.
4. RLS on `custody_records` for `nanuna`: `SELECT` only `nanuna_id = auth.uid() AND status='in_care'` (reinforces the §3 scope at the DB). — reversible: drop policy.
5. Confirm the `nanuna` role has **no** RLS grant on `visits`/`line_items`/`wallets` (AC-5). — verification step, not a forward migration.

## Test Charter

### Happy path
- An authenticated Nanuna with two `in_care` assignments ⇒ dashboard returns exactly those two children with safety badges; released children and others' children are absent. (AC-1)
- Opening a care card for one of her children ⇒ `allergies`/`medical_notes`/`special_needs`/`preferences` returned. (AC-2)
- Logging an activity note ⇒ a `custody_activity` row against her id + timestamp, an `AUDIT_LOG childcare.activity_logged`, and the note appears in her recent-entries list. (AC-4)

### Boundary / edge cases
- **EDGE-1 none assigned:** dashboard returns `[]` ⇒ empty state, not an error, no other caregivers' children.
- **EDGE-2 released mid-session:** a child released after load no longer matches the scoped predicate ⇒ absent on refresh; an open care card / pending activity for that child is denied ("no longer in your care").
- **EDGE-4 one record per child:** a child with an `in_care` row assigned to Nanuna A does **not** appear on Nanuna B's dashboard. (§M+3.3)
- Empty activity note ⇒ rejected with a validation error; no row written.

### Failure modes
- **EDGE-3 IDOR (MANDATORY):** Nanuna B requests `child/:childId` (list and direct fetch) for a child assigned to Nanuna A — or a released/non-existent child ⇒ `403 forbidden`, **no data returned**, regardless of how the id is supplied (scope from session, never client input). (AC-3, §3)
- A client supplying a `nanuna_id` in the body/query is ignored — scope always comes from the session.
- **AC-5 no billing:** no endpoint here returns or joins `VISITS`/`LINE_ITEMS`/wallet data; assert a `nanuna` role read against billing tables is denied by RLS.
- Sensitive child data is returned **only** for a held `in_care` child (assert the care card 403s once the child is released).

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| Postgres + RLS | real (local `supabase db reset`) | RLS scoping for `nanuna` on `custody_records`/`custody_activity`; billing-table denial (AC-5) |
| identity (`users`/JWT) | real | session-derived `auth.uid()`; role `nanuna` |
| profiles (`CHILDREN`) | real read | sensitive child data for the care card (AC-2) |
| AUDIT_LOG | real | `activity_logged` per entry (§M+2) |

## Threat Model

**Sensitivity flag:** true

### Assets at risk
- Sensitive child health data (`allergies`, `medical_notes`, `special_needs`, `preferences`, `photo_url`) — §4.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| IDOR — Nanuna reads a child not assigned to her via a guessed id | **med** | **high** | Same scoped predicate on list + direct fetch; scope from session; RLS `nanuna_id=auth.uid() AND in_care` (AC-3, EDGE-3) |
| Cross-caregiver / cross-mother data leak | med | high | List scoped strictly to her `in_care` assignments; no client-supplied caregiver id (AC-1) |
| Access persists after a child is released | med | med | Access keyed on *current* `in_care`; ends when the assignment ends (EDGE-2) |
| Nanuna reaches billing/money data | low | med | No billing routes/queries; RLS denies `nanuna` any billing-table read (AC-5) |
| Profile tampering by a caregiver | low | med | Read-only over `CHILDREN`; no write path here (OOS-3) |
| Audit gap on care activity | low | low | Each activity writes an `AUDIT_LOG` entry (§M+2) |

### Controls required
- Session-derived scoping on every read/write; reject client-supplied caregiver/child scope.
- RLS on `custody_records` + `custody_activity` for the `nanuna` role; no billing-table grant.
- Sensitive data returned only for a current `in_care` assignment.
- Audit every activity entry (§M+2).
- IDOR test (EDGE-3) is the headline security check.

## Risks

### RISK-1 (low): New `CUSTODY_ACTIVITY` table not in §M
Spec Q-2 left the activity-log home open; this design adds `CUSTODY_ACTIVITY` (a queryable care feed)
rather than overloading `AUDIT_LOG`. Blast radius: a new childcare-owned table. Mitigation: documented
here (D-3) and appended to the childcare service doc; each entry still writes `AUDIT_LOG` per §M+2 so
the safety trail is unaffected. Recommend a non-blocking §M note adding `CUSTODY_ACTIVITY`.

### RISK-2 (low): Two-layer scoping must stay in sync
Scope is enforced in both the NestJS service and RLS. Blast radius: a drift could narrow or (worse)
widen access. Mitigation: RLS is the backstop (defense-in-depth) so an app-layer mistake cannot widen
beyond `nanuna_id=auth.uid() AND in_care`; the IDOR test exercises the direct-fetch path.

## Non-Functional Requirements
- **NFR-1**: Dashboard list p95 < 300ms (single scoped join).
- **NFR-2**: No response from any caregiver endpoint contains billing/money fields (structural invariant, AC-5).

## Dependencies
- **DEP-1**: `us_child_checkin_assign` (the `custody_records` rows + `nanuna_id` assignments this reads).
- **DEP-2**: profiles `CHILDREN` (sensitive data for the care card).
- **DEP-3**: `audit_log` (us_mother_signup) for activity audit.

## Decisions Log

### D-1: Strictly assignment-scoped, two-layer enforcement
**Chosen: NestJS session-scoped queries + Postgres RLS (`nanuna_id=auth.uid() AND status='in_care'`)** (spec D-1, §3/§7).
Rationale (per locked decision): a Nanuna sees only her `in_care` children; scope from the session,
never client input; RLS is the backstop against an app-layer slip. Considered and rejected: show all
in-care children (violates §3/§4).

### D-2: Surface sensitive child data only for held assignments
**Chosen: return allergies/medical/special-needs/preferences only for a current `in_care` child** (spec D-2, §4/§7).
Rationale (per locked decision): safety-critical data is authorized for the assigned Nanuna and ends
with the assignment (EDGE-2).

### D-3: Activity log lives in a dedicated `CUSTODY_ACTIVITY` table (not AUDIT_LOG)
**Chosen: `CUSTODY_ACTIVITY` for the care feed; also write `AUDIT_LOG` per entry** (resolves spec Q-2).
Rationale: activity entries are a queryable, caregiver-readable feed (the recent-entries list), which is
not `AUDIT_LOG`'s job (append-only safety trail). Keeping both satisfies AC-4's "auditable" (§M+2) and
the recent-entries UX. Considered and rejected: store activity only as `AUDIT_LOG` entries (awkward to
query back per child; conflates care notes with the compliance trail).

### D-4: No billing access, structurally
**Chosen: separate caregiver app area, no billing routes/queries, RLS denies `nanuna` billing tables** (spec D-4, §3, AC-5).
Rationale (per locked decision): the `nanuna` role is care-only; structural exclusion beats hiding links.

### D-5: Activity kept simple (free-text note) in v1
**Chosen: single non-empty note field** (spec D-3; carries Q-1).
Rationale (per locked decision): keep care logging simple; structured categories (feeding/nap/incident)
deferred (Q-1) and slot into the same endpoint later.

## Challenges back to BA
(none — verdict: ready. Spec Q-2 (activity-log entity) resolved here as D-3 (`CUSTODY_ACTIVITY` +
audit); Q-1 (activity richness) carried as D-5. The IDOR test (EDGE-3) is the headline check.
Sensitivity true ⇒ Security stage will exercise the scoping/IDOR path. Recommend a non-blocking §M note
adding `CUSTODY_ACTIVITY`.)
