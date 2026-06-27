---
story_id: us_create_child_profile
services: [profiles]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§4 Onboarding & profiles", "§M Entities & schema (CHILDREN)", "§M+2 Audit & redaction"]
---

# Context Pack — us_create_child_profile

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: profiles

### Relevant Entities
- **`public.children`** (this story creates it) — source-of-truth child profile (§M `CHILDREN`).
  - `id uuid PK`
  - `mother_id uuid NOT NULL` → `public.users.id` (the §3 ownership spine; from the session, never the body)
  - `name text NOT NULL` — non-blank, **not unique** (EDGE-2)
  - `date_of_birth date NOT NULL` — past + plausible (≤ today, ≥ today−18y)
  - `allergies text` *(sensitive)*, `medical_notes text` *(sensitive)*, `special_needs text`, `preferences text` — each ≤ 2000 chars
  - `photo_url text` *(sensitive)* — Supabase Storage **object path** (private `child-photos` bucket), never bytes/public URL
  - `archived_at timestamptz` — reserved; null here (set by `us_edit_child_profile`)
  - `created_at`, `updated_at timestamptz`
- **`public.users`** (read-only, owned by identity) — resolves the owning mother by `mother_id` (§3).
- **`public.audit_log`** (created by `us_mother_signup`; shared, §M+2) — `child.created` written here with sensitive fields redacted.
- **Storage bucket `child-photos`** (this story creates it) — private; RLS path-prefixed to the owning mother's id.

### Relevant Workflows (§4 — Onboarding & profiles)
- Mother self-service create: required `name` + `date_of_birth`; optional `allergies`/`medical_notes`/`special_needs`/`preferences`/`photo`; owned by `mother_id = auth.uid()`.
- Photo uploaded out-of-band to the private `child-photos` bucket → only the object path is stored.
- Creation audited `child.created` (actor = mother), sensitive fields redacted (§M+2).
- A mother may have unbounded children (AC-5); names need not be unique (EDGE-2).

### Invariants That Apply
- `mother_id := auth.uid()` always; never from request body (§3, AC-1/AC-3).
- `name` + `date_of_birth` required + valid (past, plausible DOB); failure ⇒ no row (AC-4, EDGE-1).
- `allergies`/`medical_notes`/`photo_url` are sensitive — stored raw, **redacted** in `AUDIT_LOG` (AC-2, EDGE-5).
- `photo_url` = Storage object path under the owner's prefix; private bucket; signed-URL reads only.
- Photo failure does not block create (AC-1, EDGE-3).
- Free-text ≤ 2000 chars; over-limit rejected inline, not truncated (EDGE-4).
- Reads scoped by `mother_id = auth.uid()` (guard + RLS); non-owner reads denied (AC-3).
- Create + audit are one transaction (no unaudited sensitive write).
- **No §M+3 golden race applies** — nothing contends a unique/sequence/shared resource here.

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| profiles → identity | identity service | FK + JWT | `mother_id` FK → `public.users`; role/uid from the JWT (§3). |
| profiles → Supabase Storage | Storage | private bucket | Photo path stored; bytes never in DB; signed URLs on read. |
| profiles → (downstream) | childcare (future) | in-process event `profiles.child.created` | No v1 synchronous consumer; childcare reads child data on demand. |
