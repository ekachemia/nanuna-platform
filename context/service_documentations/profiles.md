---
service: profiles
title: Profiles
owned_phases:
  - "§4 — Onboarding & profiles (child profile portion)"
status: active
---

# Profiles

## Summary
Owns **child profiles** and the mother↔child relationship: name, date of birth, allergies, medical
notes, special needs, preferences, and photo (§4, §M `CHILDREN`). It is the **source of truth for the
sensitive child health data** that childcare and reception read when a child is taken into care
(§4, §7). It enforces that a child belongs to exactly one mother — the `mother_id` ownership spine,
one mother → many children (§3). It does **not** own auth/accounts (→ identity) or custody/care state
(→ childcare); only the durable profile. Allergies, medical notes, and the photo are **sensitive
personal data** — audited on edit with before/after and redacted in logs (§M+2), with display
restricted to the mother and authorized operators (the assigned Nanuna + reception).

## Entities owned (this service is source-of-truth)

- `CHILDREN`

## Entities read from other services

- `USERS` (read-only, owned by identity — to resolve the owning mother by `mother_id`, §3)

## Workflows supported

<!-- auto-managed: append-only -->
- Mother creates a child profile: required name + DOB, optional sensitive (allergies/medical notes/photo) + care fields; owned by `mother_id`; creation audited, sensitive fields redacted (us_create_child_profile)
- Mother edits any field (sensitive edits audited with before/after) and archives via soft-delete only — archived children hidden from normal views but retained so CUSTODY_RECORDS / LINE_ITEMS history stays intact (us_edit_child_profile)
- Reception (`reception_admin`) creates/edits/archives a profile on a mother's behalf at the desk; same field + sensitivity rules, with the AUDIT_LOG actor being the operator, not the mother (us_reception_manage_child)
- Tech: `POST /v1/profiles/children` inserts `CHILDREN` with `mother_id := auth.uid()`; photo to a private Supabase Storage bucket (`child-photos`, path-prefixed RLS) — only the object path in `photo_url`; create audited `child.created`, sensitive fields redacted; no §M+3 golden race (name non-unique, unbounded children) (us_create_child_profile)
- Tech: `PATCH /children/:id` (same create validation, `child.updated` before/after redacted) + `POST /children/:id/archive` soft-delete `archived_at` (active partial index hides archived; blocked while an open `in_care` CUSTODY_RECORD exists; idempotent re-archive); last-write-wins, no hard delete in v1 (us_edit_child_profile)
- Tech: operator-on-behalf reuses the self-service create/edit/archive handlers via a `RolesGuard` (reception_admin/admin only) on the service-role bypass; create requires an explicit confirmed target `mother_id` (validated `role='mother'`); AUDIT_LOG actor = the operator from the session, never client-supplied (us_reception_manage_child)

## Related epics

<!-- auto-managed: append-only -->
- epic_child_profiles
- us_create_child_profile
- us_edit_child_profile
- us_reception_manage_child

## Public API surface

```
POST   /v1/profiles/children            # create a child profile (mother self-service or operator on-behalf)
GET    /v1/profiles/children            # list the owner mother's active children (operators: scoped per §3/§7)
GET    /v1/profiles/children/:id        # read one child (sensitive-aware; mother + authorized operators only)
PATCH  /v1/profiles/children/:id        # edit fields (sensitive edits audited with before/after, §M+2)
POST   /v1/profiles/children/:id/archive # soft-delete / archive (blocked while child is in_care)
```

Brief notes: `mother_id` is derived from the session (operators supply the target mother explicitly),
never from client input (§3); `allergies` / `medical_notes` / `photo_url` are sensitive — redacted in
`AUDIT_LOG`, display restricted (§4, §M+2); removal is **archive only** (no hard delete in v1) to
preserve `CUSTODY_RECORDS` / `LINE_ITEMS` history; right-to-erasure is an open data-protection question.

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `profiles.child.created` | A child profile is created | `child_id`, `mother_id` |
| `profiles.child.updated` | A child profile field is edited | `child_id`, `mother_id` |
| `profiles.child.archived` | A child profile is soft-deleted (archived) | `child_id`, `mother_id` |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| _(none in v1)_ | | |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: profiles
