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
4. Write `context/prd.md`, seed `context/project_idea.md`, and seed a `context/business_logic.md` skeleton.
5. Present a ✋ human approval gate before declaring done.

**Note:** This agent does NOT decompose services and does NOT pick the stack. `context/service_mapping.md` is not touched. The stack decision happens in the first `/sdlc-ba` story.

Use the Agent tool with `subagent_type: prd`. Pass the business idea above as the agent's initial message.
