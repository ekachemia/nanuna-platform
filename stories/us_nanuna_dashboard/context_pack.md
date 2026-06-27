---
story_id: us_nanuna_dashboard
services: [childcare]
services_read: [profiles, identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§4 Onboarding & profiles (sensitive data)", "§7 Child custody", "§M Entities", "§M+2 Audit", "§M+3.3 Custody integrity"]
---

# Context Pack — us_nanuna_dashboard

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.
Read surface over custody + a simple care-activity log. Sensitivity TRUE (sensitive child data + IDOR scoping).

## Service: childcare

### Relevant Entities
- **`custody_records`** (existing, read) — scoped read: `nanuna_id = session id AND status='in_care'`.
- **`children`** (profiles, read) — `name`, `photo_url`, DOB, `allergies`, `medical_notes`, `special_needs`, `preferences` *(sensitive child health data, §4)* — returned only for a held `in_care` child.
- **`custody_activity`** (this story creates it — resolves spec Q-2) — care notes feed.
  - `id`, `child_id` FK→children, `custody_id` FK→custody_records, `nanuna_id` FK→users (author = session id), `note text NOT NULL` (non-empty), `created_at`.
- **`audit_log`** (shared, §M+2) — `childcare.activity_logged` per entry.

### Strict assignment scoping (§3 / §7) — the core requirement
- Two-layer enforcement that must agree: NestJS service derives caregiver id from the **session JWT** (`auth.uid()`), never client input; **Postgres RLS** on `custody_records`/`custody_activity` = `nanuna_id = auth.uid() AND status='in_care'` (the backstop).
- Direct child-fetch and activity-write apply the **same** scoped predicate — a path/body id never widens scope (IDOR-proof, AC-3 / EDGE-3, the headline check).
- A child appears on exactly one Nanuna's dashboard (one `in_care` row per child, §M+3.3, EDGE-4).
- Access to sensitive data ends when the assignment ends (released mid-session, EDGE-2).
- **No billing data** ever: no routes/queries into `visits`/`line_items`/`wallets`; RLS denies `nanuna` those tables (AC-5).

### Endpoints
- `GET /v1/childcare/dashboard` — her `in_care` children (+ safety badges); `[]` ⇒ empty state (EDGE-1).
- `GET /v1/childcare/dashboard/child/:childId` — care card with sensitive data; `403` if not her current `in_care` child (EDGE-3 IDOR).
- `POST /v1/childcare/activity {childId, note}` — log a note (scoped); empty note rejected; writes `custody_activity` + `AUDIT_LOG` (AC-4).
- `GET /v1/childcare/dashboard/child/:childId/activity` — her recent entries for that child (scoped).

### Invariants That Apply
- Reads are exactly her current `in_care` assignments; scope from session, never client input (§3).
- Sensitive child data returned only for a held `in_care` child; access ends with the assignment (§4, EDGE-2).
- One `in_care` row per child ⇒ one dashboard (§M+3.3).
- No billing/money exposure to `nanuna` (AC-5) — structural + RLS.
- Read-only over `CHILDREN` (OOS-3).
- Every activity entry audited; empty notes rejected (§M+2, AC-4).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| childcare → identity | `users` / JWT | auth | session-derived `auth.uid()`; role `nanuna` (§3) |
| childcare → profiles | `children` | read | sensitive child data for the care card (AC-2) |
| childcare ✗ billing | `visits`/`line_items`/`wallets` | **denied** | no access for `nanuna` (AC-5) — structural + RLS |
