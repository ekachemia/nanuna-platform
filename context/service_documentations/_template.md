---
service: <kebab-case-name>
title: <Human-readable name>
owned_phases:
  - "§N — <Phase name from business_logic.md>"
  - "§M — <another phase>"
status: planned                 # planned | active | deprecated
---

# <Service title>

## Summary
One paragraph. What this service is responsible for. Where its bounded context starts and ends. What it is NOT responsible for (helps disambiguate against neighboring services).

## Entities owned (this service is source-of-truth)

- `TABLE_ONE`
- `TABLE_TWO`
- `TABLE_THREE` (only the rows where `<condition>` — if ownership is conditional)

If ownership of a table is split with another service, document the split rule here.

## Entities read from other services

- `OTHER_TABLE` (read-only) — owned by `<other-service>`. Used for `<reason>`.

## Workflows supported

Reference `business_logic.md` sections:
- Phase N — <name>
- Phase M — <name>
- Cross-cutting: <e.g. "auth on every request">

## Public API surface

```
POST /v1/<service>/<resource>
GET  /v1/<service>/<resource>/:id
PATCH /v1/<service>/<resource>/:id
DELETE /v1/<service>/<resource>/:id
```

Brief notes on auth, rate limits, idempotency-key support.

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| `<service>.<entity>.<verb>` | <trigger> | `<id>`, `<changed_field>`, … |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| `<other-service>.<entity>.<verb>` | `<other-service>` | <action — update local denorm, fan-out, etc.> |

## Persistence

- Database: <Postgres / something>
- Schema/DB name: <name>
- Migration tool: <name>
- Shared with other services? (yes/no, and why)

## Critical invariants

Rules this service enforces internally. The tech-architect will check that new features don't violate these.

- Invariant 1
- Invariant 2

## Open questions

Things still unsettled about this service's scope or interface. Resolved during periodic architecture review, not per-feature.

- Q-1: <question>
