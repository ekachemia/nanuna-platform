---
name: designing-test-cases
description: Use when deciding which test cases to write for a feature or filling a coverage matrix, especially when the acceptance criteria leave gaps around boundaries, invalid input, and state combinations.
---

# Designing test cases

## Overview

Acceptance criteria give you the happy paths. Most defects live in what the ACs *don't*
enumerate: boundaries, invalid input, and state combinations that look unreachable. Use classic
black-box heuristics to derive cases systematically instead of testing the obvious three.

**Core principle:** cover *classes of behaviour*, not example values. One test per equivalence
class plus its boundaries beats ten arbitrary inputs.

## When to use

- Building the tester's coverage matrix (every AC, EDGE, RISK → a test).
- An AC says "valid X" without enumerating invalid/edge X.
- A feature has multiple flags or states that combine.

## The heuristics

| Heuristic | Use for | Yields |
|---|---|---|
| **Equivalence partitioning** | inputs with classes (valid / invalid / empty) | one case per class |
| **Boundary value analysis** | ranges, limits, counts | min−1, min, max, max+1 (e.g. an application cap, a countdown timer, an expiry) |
| **Decision table** | combinations of conditions | one row per combo (e.g. `account_type` × optional-field present × region) |
| **State transition** | status machines | every legal transition + every *illegal* one rejected |

## Example

For a signup story's AC-3 (required-field validation), don't write one "missing field" test —
partition:

- valid account type A (happy), valid account type B (happy)
- each required field missing, one test per field → 422
- ToS unchecked → 422
- type-specific required document absent → 422 (decision-table cell: `type=B × doc=absent`)
- email already exists → 409 (boundary between "new" and "duplicate")

State-transition example (`<ENTITY>.status`): assert `pending → active` works **and**
`active → pending` is rejected.

## Common mistakes

- **Only testing valid input** → invalid classes are where bugs hide.
- **Many values from the same class** → redundant; pick one + its boundaries.
- **Ignoring illegal transitions** → a state machine that allows a backward jump is a real bug.
- **Forgetting the multi-tenancy assertion** → every list/detail test also asserts cross-tenant
  isolation (see scoping-tenant-queries).
