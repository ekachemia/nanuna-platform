---
description: Pick the product's tech stack — a one-time, global step run after your first story clears BA. Writes the Stack section of CLAUDE.md.
argument-hint: "(no arguments)"
---

Invoke the `stack-picker` subagent to choose this product's technology stack. Run this **once per project**, after your first story has cleared the BA stage and before any story reaches build.

The subagent will:
1. Read `context/prd.md` (especially **Section 8 — Stack constraints**), `context/business_logic.md`, `context/service_mapping.md` (if present), and `CLAUDE.md`'s current `Stack` section.
2. Guard against re-running: if the stack is already chosen, ask whether to revise or abort.
3. Interview you via `AskUserQuestion` over the stack decisions — backend language/framework, frontend framework, database, test command, DB-setup command, hosting/infra, and third-party services — honoring the PRD's stack constraints and recommending an option for each fork.
4. Write the chosen stack into `CLAUDE.md`'s `## Stack` section in the format the build, verify, security, and tech agents consume (languages, frameworks, the test command, the DB-setup command, tooling, and a Decisions log).

It makes **no GitHub calls** and **no board mutations** — it edits `CLAUDE.md` only, like `/sdlc-prd`.

Use the Agent tool with `subagent_type: stack-picker`. Pass `$ARGUMENTS` as the agent's initial message.
