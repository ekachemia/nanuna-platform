---
story_id: us_reception_manage_child
services: [profiles]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy (operator cross-mother)", "§4 Onboarding & profiles (reception on behalf)", "§7 Child custody (in_care)", "§M Entities & schema (CHILDREN, USERS)", "§M+2 Audit, actor attribution & redaction"]
---

# Context Pack — us_reception_manage_child

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: profiles

### Relevant Entities
- **`public.children`** (created by `us_create_child_profile`; edited/archived by `us_edit_child_profile`).
  - No schema change here. Operator create sets `mother_id` = the **confirmed target mother's** id (never the operator's).
  - Edit/archive reuse the self-service logic verbatim (validation, redaction, soft-delete, in-care block).
- **`public.users`** (read-only, owned by identity) — validate target `mother_id` is `role = 'mother'`; operator role (`reception_admin`/`admin`) read from JWT `app_metadata`.
- **`public.audit_log`** (shared, §M+2) — `child.created/updated/archived` with `actor_user_id` = the **operator** (`auth.uid()`), sensitive fields redacted.
- **`public.custody_records`** (read-only, owned by childcare, §7) — open `in_care` blocks archive (AC-5).

### Relevant Workflows (§4 reception-on-behalf; §3 operator authz)
- `reception_admin` selects + confirms a target mother, then creates/edits/archives her child at the desk.
- Same field rules / sensitivity / validation / soft-delete as self-service (AC-3); only authorization + attribution differ.
- Audit actor is the operator, not the mother (D-1, §M+2).
- This story does not create mother accounts (OOS-3); a missing account → `mother_not_found` (EDGE-2).

### Invariants That Apply
- Only `role ∈ {reception_admin, admin}` may manage cross-mother; `mother`/`nanuna` → 403, no read/write (AC-4, EDGE-5, §3).
- Create `mother_id` = explicit confirmed target (validated `role='mother'`), never the operator (AC-1, EDGE-1).
- Audit actor = `auth.uid()` of the operator; no client-supplied actor accepted (D-1, EDGE-4, §M+2).
- Field/optionality/sensitivity/validation/soft-delete/in-care rules identical to self-service — no drift (AC-3, AC-5). The reused archive guard is the **corrected** one (`us_edit_child_profile` D-5/D-6): `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` → assert no open `in_care` record → set `archived_at`; the §7 check-in path takes `FOR UPDATE` on the same `children` row, so archive ∥ check-in serialize and a child is never both `archived` and `in_care`.
- **Mandatory desk archive ∥ check-in parallel test** (desk = likeliest race site): exactly one of operator-archive / check-in wins; never both archived and `in_care`.
- Sensitive `allergies`/`medical_notes`/`photo_url` redacted in every desk audit (AC-3, §M+2).
- Operator routes run under the **service-role bypass** (RLS own-row cannot express operator-cross-mother); the `RolesGuard` + target validation is the authorization boundary (D-3).
- Concurrent mother+reception edits: last-write-wins + dual-actor audit (EDGE-3, D-5).
- **No §M+3 golden race applies to the cross-actor *edit*** — no contended unique/sequence/shared resource; cross-actor edit concurrency covered by the dual-actor audit assertion. (Archive is different — see the archive ∥ check-in cooperating lock + mandatory parallel test above.)

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| profiles → identity | identity | JWT roles + `USERS` read | Operator role gate; target `mother_id` validated `role='mother'` (DEP-2). |
| profiles → Supabase Postgres | service-role connection | RLS bypass | Operator writes cross-mother with server-set `mother_id`; bypass confined to guarded operator routes (D-3, RISK-2). |
| profiles → childcare | childcare | read `custody_records` + shared `children` `FOR UPDATE` lock | In-care block on archive (AC-5); desk archive and `us_child_checkin_assign` check-in serialize on the same `public.children` row lock so a child is never both archived and `in_care` (D-6; desk = likeliest race site). |
| profiles → Supabase Storage | Storage | private bucket | Photo path on create/edit (same as self-service). |
| profiles → (downstream) | childcare (§7) | child available to check-in | Created profile feeds the §7 check-in flow (AC-1). |
