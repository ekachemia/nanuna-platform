---
description: Independent design review of a tech story before the contract locks — owns the tech→dev advance
argument-hint: <story_id, e.g. us_example_feature>
---

Invoke the `design-critic` subagent. The story whose design to review is:

$ARGUMENTS

Run this **after `/sdlc-tech`** and before build. The critic reviews the design with **fresh context** (it did not write it). It will:
1. Read `stories/$ARGUMENTS/spec.md` and `stories/$ARGUMENTS/tech.md` (+ `ux.md`/`context_pack.md`) and abort if the design is missing, routes upstream, or the stack is `TBD`.
2. Adversarially review across seven dimensions: AC/EDGE traceability, contract completeness, concurrency vs golden races, threat-model correctness (incl. catching an under-set `sensitivity` flag), schema/migration safety, multi-tenancy, idempotency.
3. Write `stories/$ARGUMENTS/tech_review.md` with a verdict (`pass`/`block`) and findings.
4. **On `block`:** report the blocking findings; no advance — re-run `/sdlc-tech $ARGUMENTS` to fix, then review again.
5. **On `pass`:** one approval gate, then emit `advance(tech→dev)` + `flag_security(sensitive=…)` to the Administrator — the advance the Tech Architect deliberately does not own.

This is the independent gate on the pivot artifact: the agent that wrote the design is not the one that clears it.

Use the Agent tool with `subagent_type: design-critic`. Pass `$ARGUMENTS` as the agent's initial message.
