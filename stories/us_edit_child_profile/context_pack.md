---
story_id: us_edit_child_profile
services: [profiles]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§4 Onboarding & profiles", "§7 Child custody (in_care)", "§M Entities & schema (CHILDREN, CUSTODY_RECORDS)", "§M+2 Audit & redaction"]
---

# Context Pack — us_edit_child_profile

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: profiles

### Relevant Entities
- **`public.children`** (created by `us_create_child_profile`; this story edits + archives it).
  - Edit touches `name`, `date_of_birth`, `allergies`*(sensitive)*, `medical_notes`*(sensitive)*, `special_needs`, `preferences`, `photo_url`*(sensitive)*; bumps `updated_at`.
  - `archived_at timestamptz` — reserved column; this story writes it (active → archived). No physical delete.
- **`public.audit_log`** (shared, §M+2) — writes `child.updated` (before/after, sensitive redacted) and `child.archived`.
- **`public.custody_records`** (read-only, owned by childcare, §7/§M) — open `in_care` existence check blocks archive (AC-5).
- **`public.users`** (read-only, owned by identity) — `mother_id` ownership resolution (§3).

### Relevant Workflows (§4 edit/archive; §7 in-care guard)
- Mother edits any owned, active child under the create validation rules (name + DOB required/valid).
- Every field-changing edit audits `child.updated`; sensitive changes carry before/after, redacted (§M+2).
- Archive = soft-delete: set `archived_at`, retain the row so `CUSTODY_RECORDS`/`LINE_ITEMS` history resolves.
- Archive blocked while the child has an open `in_care` CUSTODY_RECORD (§7).
- Archived children hidden from active + default selectable lists; retrievable for history.

### Invariants That Apply
- Edit/archive only on a child owned by `auth.uid()` (guard + RLS); non-owner ⇒ no read/write, no leakage (EDGE-1, §3).
- Same required/optional + validation as create; invalid merged result ⇒ no write (AC-1).
- Every field-changing edit audits `child.updated`; sensitive before/after redacted (AC-2, EDGE-3).
- Blanking a sensitive field is an audited change, not a no-op (EDGE-4).
- Archive is soft-delete only — never physical delete (AC-3, D-1).
- Archived rows excluded from active list (served by the `archived_at IS NULL` partial index), still retrievable for history (AC-4).
- Archive refused while `in_care`; no `archived_at` set (AC-5).
- **Archive ∥ check-in serialize on the SAME `public.children` row lock (D-5):** archive does
  `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` → asserts no `in_care` record → sets
  `archived_at`; the check-in path (`us_child_checkin_assign`) takes `FOR UPDATE` on the same row →
  asserts `archived_at IS NULL` → inserts custody. A child can never be both `archived` and `in_care`.
  Locking `children` in the archive path **alone** does NOT serialize check-in (which inserts into
  `custody_records`) — both sides taking the same lock is what closes the TOCTOU window.
- **Mandatory parallel-transaction test:** archive ∥ check-in of the same child — exactly one wins;
  never both archived and `in_care`. (AC-5 / NFR-2)
- Re-archive is idempotent — no second write / duplicate audit (EDGE-2).
- Concurrency on the *edit* path: last-write-wins (D-3); no hard delete / no self-serve restore in v1 (D-4, Q-1/Q-2).
- **No §M+3 golden race applies to the edit path** — single owned-row update. The archive-vs-check-in
  interleaving IS a real concurrency hazard (covered by the cooperating lock + mandatory parallel test above).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| profiles → identity | identity | FK + JWT | `mother_id` ownership / role (§3). |
| profiles → childcare | childcare | read `custody_records` + shared `children` `FOR UPDATE` lock | Open `in_care` existence check blocks archive (AC-5); archive and `us_child_checkin_assign` check-in serialize on the same `public.children` row lock so a child is never both archived and `in_care` (D-5/DEP-4); degrades to "no record" if childcare not yet shipped (RISK-2). |
| profiles → Supabase Storage | Storage | private bucket | Photo replace updates `photo_url` path; old object swept later (RISK-1). |
| profiles → (downstream) | — | in-process events | Emits `profiles.child.updated`, `profiles.child.archived` (no v1 synchronous consumer). |
