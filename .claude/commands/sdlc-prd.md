---
description: Turn a business idea into a Product Requirements Document at project inception. Runs ONCE per project before any stories or epics exist.
argument-hint: <business idea in plain English>
---

Invoke the `prd` subagent. The user wants to conduct the project-inception PRD interview for the following idea:

$ARGUMENTS

The subagent will:
1. Read `context/prd.md`, `context/project_idea.md`, `context/business_logic.md`, and `CLAUDE.md` to check what already exists.
2. Run a fixed eight-section interview covering: problem · target users/roles · value proposition · scope boundaries · success metrics · high-level capabilities · constraints · stack constraints.
3. Challenge vague answers and present options for genuine forks via `AskUserQuestion`.
4. Write `context/prd.md` and seed `context/project_idea.md` + a `context/business_logic.md` skeleton. It does **not** draft user stories — the Epic Curator now derives epics and their stories top-down from the PRD's capabilities.
5. Present a ✋ human approval gate before declaring done.

**Note:** This agent does NOT decompose services, does NOT create stories/tasks, and does NOT pick the stack. `context/service_mapping.md` is not touched. The stack decision happens in the dedicated `/sdlc-stack` step. Next step after the PRD is `/sdlc-epic`, which forms epics and stories from this PRD.

Use the Agent tool with `subagent_type: prd`. Pass the business idea above as the agent's initial message.
