---
description: Produce a tech story for an approved user story via the tech-architect subagent
argument-hint: <story_id, e.g. us_example_feature>
---

Invoke the `tech-architect` subagent. The user wants to design:

$ARGUMENTS

The subagent will:
1. Read the user story spec at `stories/$ARGUMENTS/spec.md` (must exist). Also reads `stories/$ARGUMENTS/ux.md` if present for the UX delta.
2. Read `context/business_logic.md`, `context/service_mapping.md`, `context/service_documentations/*.md`, `CLAUDE.md`, and any existing tech designs under `stories/*/tech.md`.
3. Calibrate (constraints + complexity).
4. Drive the 12-item architectural checklist via `ask`, `challenge`, and `decide` actions (item 12 is the threat model).
5. Write `stories/$ARGUMENTS/tech.md` with the design: Typed Contract Slot (stack-native or language-neutral advisory if Stack=TBD), Schema Changes, Test Charter, Threat Model with sensitivity flag, Risks, NFRs, Dependencies, Decisions Log, and Challenges back to BA (if any).
6. Auto-update `context/service_documentations/<service>.md` (append-only) if the design adds public APIs / events / cross-service dependencies.
7. Write `stories/$ARGUMENTS/context_pack.md` — the pre-digested per-service domain slice for this story.
8. Run an author self-review (AC→design→test-charter traceability), then **hand off to the independent design critic** — it does **not** advance the board itself. On `verdict: ready` it tells you to run `/sdlc-tech-review $ARGUMENTS`, which reviews the contract with fresh eyes and owns the `tech→dev` advance + `flag_security`. No `gh`, `git`, `mv`, or transition calls from this agent.

Use the Agent tool with `subagent_type: tech-architect`. Pass `$ARGUMENTS` as the agent's initial message.
