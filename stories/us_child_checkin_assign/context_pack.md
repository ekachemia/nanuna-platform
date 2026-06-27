---
story_id: us_child_checkin_assign
services: [childcare]
services_read: [profiles, billing, identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§6 Arrival & visit open", "§7 Child custody", "§M Entities & schema", "§M+2 Audit", "§M+3.3 Custody integrity", "§M+3.6 Ratio cap"]
---

# Context Pack — us_child_checkin_assign

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: childcare

### Relevant Entities
- **`custody_records`** (this story creates it) — the safety chain of custody **and** the childcare meter.
  - `id uuid PK`
  - `child_id uuid` FK → children
  - `mother_id uuid` FK → users (denorm for §3 scoping; resolved from `children.mother_id`)
  - `visit_id uuid` FK → visits (the mother's single `open` visit, §6)
  - `nanuna_id uuid` FK → users (role `nanuna`); auto-assigned under the cap
  - `check_in_at timestamptz NOT NULL DEFAULT now()` — authoritative meter start (§8)
  - `check_out_at timestamptz NULL` — set at release (us_child_release)
  - `status custody_status` enum `in_care | released`, default `in_care`
  - `metered_minutes int NULL`, `billed_gel numeric(10,2) NULL` — set once at release (us_childcare_metering)
- **`children`** (profiles, read here **`FOR UPDATE`**) — `mother_id`, `allergies`, `medical_notes`, `special_needs`, `preferences`, `photo_url` *(sensitive child health data, §4)*, **`archived_at`**. Check-in locks this row (`SELECT ... FROM public.children WHERE id=:child FOR UPDATE`) and asserts `archived_at IS NULL`; this is the serialization point shared with the archive path.
- **`visits`** (billing, read-only here) — read the mother's `status='open'` row (§6).
- **`audit_log`** (shared, §M+2) — write `childcare.custody.checked_in` per check-in/assignment.

### The two golden races (DB-enforced, non-skippable tests)
- **§M+3.3 custody integrity:** partial UNIQUE index `(child_id) WHERE status='in_care'` ⇒ at most one `in_care` per child (AC-4, EDGE-2).
- **§M+3.6 ratio cap = 2:** in the assignment transaction, `pg_advisory_xact_lock(hashtextextended(nanuna_id::text,0))`, `COUNT(*)` her `in_care` rows, insert only if `< cap`; auto-advance to the next under-cap Nanuna; block if none (AC-2/AC-3, EDGE-1). Cap from env `CHILDCARE_RATIO_CAP` (default 2).

### Cooperating lock with the archive path (fixes us_edit_child_profile F-1; MANDATORY parallel test)
- The check-in transaction takes `SELECT ... FROM public.children WHERE id=:child FOR UPDATE` and
  asserts **`archived_at IS NULL`** before inserting the custody row (reject archived child →
  `child_archived`). This `children` lock is **in addition to** the ratio-cap advisory lock.
- The archive path (`us_edit_child_profile` / `us_reception_manage_child`) takes `FOR UPDATE` on the
  **same** `children` row before checking for an open `in_care` record and setting `archived_at`.
- Because both contend on the same row lock, archive ∥ check-in **serialize**: a child can never be
  both `archived` and `in_care`. **Mandatory archive ∥ check-in parallel-transaction test** — exactly
  one wins, both interleavings.

### Relevant Workflows (§6, §7)
- Resolve the mother's single `open` VISIT first; refuse with `no_open_visit` if none (EDGE-3).
- One DB transaction per child: declarative custody-integrity guard → advisory-locked cap check + auto-assign → insert `in_care` row → audit → emit `childcare.custody.checked_in`.
- Each child is its own row/transaction; a partial block does not roll back the others (AC-5).
- Assignment is automatic (D-1); reception never picks the caregiver.

### Invariants That Apply
- At most one `in_care` per child (partial unique index, §M+3.3).
- A Nanuna never exceeds cap=2 `in_care` children (advisory-lock + count, §M+3.6).
- `mother_id`/`visit_id`/`nanuna_id` are server-resolved, never client input (§3).
- No orphaned `in_care` row on failure (all-or-nothing transaction).
- Check-in of an archived child is rejected (`children` `FOR UPDATE` + `archived_at IS NULL`); archive ∥ check-in serialize on the shared `children` row lock so a child is never both `archived` and `in_care`.
- Every check-in + assignment is audited in-transaction (§M+2, safety-critical).
- The assigned Nanuna reads the child's sensitive data only while she holds it `in_care` (AC-6, §4) — RLS-scoped.

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| childcare → profiles | `children` | read **`FOR UPDATE`** | resolve `mother_id`; read sensitive child data (AC-6); assert `archived_at IS NULL`; the lock serializes against the profiles archive path (D-6) |
| childcare → billing | `visits` | read | resolve the mother's `open` visit; refuse if none (EDGE-3) |
| childcare → billing | `childcare.custody.checked_in` | in-process event | observability only; **no** line item at check-in (metering is at release — OOS-2) |
| childcare → identity | `users` | read/auth | actor + candidate `nanuna` pool; role from JWT (§3) |
