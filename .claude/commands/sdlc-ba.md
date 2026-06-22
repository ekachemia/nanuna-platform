---
description: Start a new feature spec via the business-analyst subagent
argument-hint: <feature description in plain English>
---

Invoke the `business-analyst` subagent. The user wants to spec the following feature:

$ARGUMENTS

The subagent will:
1. Read `context/business_logic.md`, `context/project_idea.md`, `context/service_mapping.md`, `context/service_documentations/*.md`, and `CLAUDE.md`.
2. Run a calibration turn (UX-mode vs schema-mode + complexity assessment).
3. Drive coverage of the 10-item checklist via `ask`, `challenge`, and `decide` actions.
4. Write the final user story to `work_in_progress/user_stories/us_<slug>.md` with `status: needs-design`.

Use the Agent tool with `subagent_type: business-analyst`. Pass the feature description above as the agent's initial message.
