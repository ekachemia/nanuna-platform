---
name: scoping-tenant-queries
description: Use when writing any query, endpoint, or list view that reads or writes tenant-owned data, to stop one tenant from seeing another's rows (IDOR / cross-tenant leak). Covers session-derived scoping and ownership re-checks.
---

# Scoping tenant queries

## Overview

Your tenancy spine (see your `business_logic.md` roles & multi-tenancy section) scopes every
actor to a tenant, identified by `<tenant_id>` derived from the authenticated session. Almost
every business table is owned by one tenant. **Every query that touches a tenant-owned table
must filter by the tenant id taken from the authenticated session — never from the request
body, URL, or any client-supplied value.**

**Core principle:** the tenant id comes from the session, always. Trusting a client-supplied
`<tenant_id>` is the classic IDOR bug.

## When to use

- Any list/detail endpoint returning tenant data (`<ENTITY>` lists, applications, records, …).
- Any write to a tenant-owned table.
- Any join that could cross tenants.
- **Not** for genuinely global/reference tables or an explicitly public/unauthenticated view —
  but confirm ownership against `context/service_mapping.md` first.

## Quick reference

| Do | Don't |
|---|---|
| `WHERE tenant_id = :session.tenant_id` | `WHERE tenant_id = :body.tenant_id` |
| Derive tenant from the auth token/session | Accept tenant id from URL / query / body |
| Default-deny: no tenant scope → no rows | Default-allow: forget the filter → leak |
| Assert the scope in a test (see designing-test-cases) | Assume the ORM "handles it" |

## Example (adapt to the chosen stack)

```sql
-- GET /<resource>  — session_tenant_id is server-derived, never from the client
SELECT * FROM <entity_table>
WHERE tenant_id = $session_tenant_id          -- scope first
  AND id = $requested_id;                     -- ownership re-checked even on a detail fetch
```

A detail fetch by id still filters by tenant: requesting another tenant's record id must return
404/empty, **not** the row.

## Common mistakes

- **Detail-by-id without tenant filter** → `WHERE id = :id` alone lets anyone read any row.
  Always `AND tenant_id = :session.tenant_id`.
- **Trusting `tenant_id` in the payload** → attacker sets it to a victim's id.
- **Cross-tenant join leak** → a join to a table you forgot to scope re-introduces the leak.
- **Relying on the UI to hide it** → the API is the boundary, not the screen.
