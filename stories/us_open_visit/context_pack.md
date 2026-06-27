---
story_id: us_open_visit
services: [billing]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§1 The visit is the spine", "§3 Roles & multi-tenancy", "§6 Arrival & visit open", "§M Entities & schema (VISITS)", "§M+2 Audit", "§M+3.2 Single open visit"]
---

# Context Pack — us_open_visit

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: billing

### Relevant Entities
- **`VISITS`** (`public.visits`) (this story creates it) — the spine; one per mother per arrival.
  - `id uuid PK`
  - `mother_id uuid` → `public.users(id)` (role=mother) — the §3 tenancy spine
  - `status visit_status NOT NULL DEFAULT 'open'` — enum `open | payment_pending | settled`
  - `opened_at timestamptz`, `opened_by uuid` → operator `public.users(id)`
  - `closed_at timestamptz NULL`, `closed_by uuid NULL` — set at close (`us_close_visit`)
  - `total_gel bigint NOT NULL DEFAULT 0` — **integer minor units (tetri)**, GEL; `0` at open, finalized at close
  - **Partial-unique index** `visits_one_open_per_mother` on `(mother_id) WHERE status='open'` — the §M+3.2 golden race.
- **`AUDIT_LOG`** (`public.audit_log`) — created in `us_mother_signup`; this story appends `visit.opened` (before=none, after=new visit).
- **`USERS`** (`public.users`, identity, read-only here) — validate the target `mother_id` has `role='mother'`; resolve operator role from JWT.

### Relevant Workflows (§6 — Arrival & visit open)
- On arrival, `reception_admin` explicitly opens the single `open` VISIT for the mother (§6).
- At most one `open` visit per mother (§M+3.2); re-open reuses the existing one rather than creating a second.

### Invariants That Apply
- At most one `open` VISITS row per mother — DB partial-unique index, not app logic (§M+3.2, AC-3, EDGE-1).
- Re-open is an idempotent no-op: same row, no second row, no `visit.opened` audit, no `billing.visit.opened` emission (AC-2).
- `opened_by` = authenticated operator from the session, never client input (§3).
- Open only for a `USERS` row with `role='mother'`; operator-only action (`reception_admin`/`admin`) (AC-4, EDGE-3).
- `total_gel = 0` (tetri) at open; settled/payment_pending prior visits don't block a new open (EDGE-2).
- Money is GEL, VAT-inclusive, integer minor units; no amount computed here (§M+1).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| billing → identity | `public.users` | shared DB read | validate target `mother_id` is `role='mother'`; resolve operator role from JWT `app_metadata` (§3). |
| billing → (downstream) | payments / notifications | in-process event `billing.visit.opened` | emitted on a **new** open only (not reuse); no consumer required for this story (no-op stub OK). |
| billing ← scheduling / childcare | (none in this story) | — | charges from those producers land in `us_post_charges`, not here. |
