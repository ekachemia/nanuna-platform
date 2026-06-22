---
story_id: <fill me in>
status: draft
author: tech-architect
created: <fill me in>
services: []
sensitivity: false
---

# Tech Design — <fill me in — story title>

## Typed Contract Slot

<!-- Define the public interface this story introduces or modifies.
     If Stack is set: emit in the stack's chosen language/format (e.g. TypeScript interface, Python dataclass, OpenAPI path).
     If Stack = TBD: use the language-neutral interface table below and mark this section with a CONFORMANCE ADVISORY. -->

> **CONFORMANCE ADVISORY (Stack = TBD):** The table below is stack-neutral. Once the stack is chosen, replace this section with a typed definition in the target language/format before implementation begins.

| Name | Direction | Type (neutral) | Required | Description |
|---|---|---|---|---|
| <fill me in> | request / response / event | string / int / bool / uuid / datetime / enum / object | yes / no | <fill me in> |

### Invariants

<!-- Business rules that must hold at the API boundary (e.g. "amount must be > 0", "email must be verified before this call"). -->

- <fill me in>

## Schema Changes

<!-- List every new or modified table/collection, column/field, index, and migration step. If no schema changes, write "None." -->

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| <fill me in> | add / alter / drop | <fill me in> |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| <fill me in> | <fill me in> | <fill me in> | yes / no | <fill me in> | <fill me in> |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| <fill me in> | <fill me in> | btree / unique / gin | <fill me in> |

### Migration steps

1. <fill me in>

## Test Charter

<!-- The developer and tester read this section as a contract for what must be tested.
     List: happy-path cases, boundary/edge cases, failure modes, and integration points to stub or hit real. -->

### Happy path

- <fill me in>

### Boundary / edge cases

- <fill me in>

### Failure modes

- <fill me in>

### Integration points

| Dependency | Test approach (stub / real / contract) | Notes |
|---|---|---|
| <fill me in> | stub / real / contract | <fill me in> |

## Threat Model

<!-- Set `sensitivity: true` in frontmatter if ANY of the following apply:
     - Handles PII, payment data, credentials, or tokens
     - Changes authorization or permission logic
     - Introduces a new external integration or webhook
     - Exposes a new public endpoint
     If sensitivity is false, this section may be brief. -->

**Sensitivity flag:** <true / false — must match frontmatter>

### Assets at risk

- <fill me in>

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| <fill me in> | low / med / high | low / med / high | <fill me in> |

### Controls required

- <fill me in>

## Open Questions

- <fill me in>

## Decisions Log

- <fill me in>
