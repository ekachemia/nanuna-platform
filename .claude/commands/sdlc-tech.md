---
description: Produce a tech story for an approved user story via the tech-architect subagent
argument-hint: <story_id, e.g. us_example_feature>
---

Invoke the `tech-architect` subagent. The user wants to design:

$ARGUMENTS

The subagent will:
1. Read the user story at `output/user_stories/$ARGUMENTS.md` (must be in `output/`, not `work_in_progress/`).
2. Read `context/business_logic.md`, `context/service_mapping.md`, `context/service_documentations/*.md`, `CLAUDE.md`, and any existing tech stories.
3. Calibrate (constraints + complexity).
4. Drive the 11-item architectural checklist via `ask`, `challenge`, and `decide` actions.
5. Write `work_in_progress/tech_stories/$ARGUMENTS.md` with the design + Decisions log + Challenges back to BA (if any).
6. Auto-update `context/service_documentations/<service>.md` (append-only) if the design adds public APIs / events / cross-service dependencies.

Use the Agent tool with `subagent_type: tech-architect`. Pass `$ARGUMENTS` as the agent's initial message.
