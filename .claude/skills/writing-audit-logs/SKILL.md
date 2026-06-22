---
name: writing-audit-logs
description: Use when implementing any create/update/delete that changes a status, money, or permission field, or any security event (signup, login, verification, payout) that must leave a trail. Covers what to capture, before/after state, and redaction.
---

# Writing audit-log entries

## Overview

Every status, money, or permission mutation writes one `<AUDIT_TABLE>` row (see your
`business_logic.md` audit-requirements section). The audit log is an append-only ledger: it
records *who* changed *what*, *when*, and the *before/after* shape — never the secret values
themselves. If a mutation can be disputed, reversed, or audited, it must be logged in the
**same transaction** that makes the change.

**Core principle:** the audit row is part of the mutation, not a side effect. Same transaction,
or neither happens.

## When to use

- Any INSERT/UPDATE/DELETE on a `.status` column (e.g. `<ENTITY>.status`,
  `<ENTITY>.verification_status`).
- Any money movement: ledger entries, invoices, payments, payouts.
- Any permission/role change: role assignments, admin flags, MFA factors.
- Identity/security events: signup, email verification, login, password reset.
- **Not** for read-only queries or pure UI state.

## Quick reference — every row captures

| Field | Value | Note |
|---|---|---|
| `actor_user_id` | the authenticated user | `NULL` only for pre-auth events (e.g. the signup insert itself) |
| `owner_type` / `owner_id` | the tenant the row belongs to | your `<tenant_type>` + `<tenant_id>` |
| `entity_type` / `entity_id` | what changed | e.g. `'<entity>'`, the entity id |
| `action` | verb | `'created'` / `'updated'` / `'status_changed'` |
| `before_state` | row before (or `NULL` on insert) | **redact secrets** |
| `after_state` | row after | **redact secrets** |

## Redaction (non-negotiable)

`password_hash`, raw tokens, full card/IBAN, and any sensitive document body are **never**
written to `before_state`/`after_state`. Store a redacted marker or the column name only.

## Example (SQL — adapt to the chosen stack)

```sql
-- inside the SAME transaction as the status change
UPDATE <entity_table> SET status = 'active' WHERE id = $1 AND status = 'pending';

INSERT INTO <audit_table>
  (actor_user_id, owner_type, owner_id, entity_type, entity_id, action, before_state, after_state)
VALUES
  ($actor, '<tenant_type>', $tenant_id, '<entity>', $1, 'status_changed',
   jsonb_build_object('status','pending'),
   jsonb_build_object('status','active'));
```

## Common mistakes

- **Logging after commit** → if the commit succeeds but the log insert fails, you have an
  unaudited change. Same transaction.
- **Dumping the whole row** including `password_hash`/tokens → redact.
- **`actor_user_id` = the affected user on system actions** → use the real actor; `NULL` for
  pre-auth, never a fake "system" user unless your domain doc defines one.
- **Skipping the log on "small" status flips** → every status change, no exceptions.
