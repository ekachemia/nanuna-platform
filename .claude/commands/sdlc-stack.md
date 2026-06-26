---
description: Pick the product's tech stack — the one-time gate between BA and UX. Writes the Stack section of CLAUDE.md and records it on the board.
argument-hint: "(no arguments)"
---

Invoke the `stack-picker` subagent to choose this product's technology stack. Run this **once per project** as the gate between BA and UX — after your first story clears BA and before it advances into UX/build.

The subagent will:
1. Read `context/prd.md` (especially **Section 8 — Stack constraints**), `context/business_logic.md`, `context/service_mapping.md` (if present), and `CLAUDE.md`'s current `Stack` section.
2. Guard against re-running: if the stack is already chosen, ask whether to revise or abort.
3. Interview you via `AskUserQuestion` over the stack decisions — backend language/framework, frontend framework, database, test command, DB-setup command, hosting/infra, and third-party services — honoring the PRD's stack constraints and recommending an option for each fork.
4. Write the chosen stack into `CLAUDE.md`'s `## Stack` section in the format the build, verify, security, and tech agents consume (languages, frameworks, the test command, the DB-setup command, tooling, and a Decisions log).
5. Record the decision on the board by POSTing a single `update_context` (`Stack` section) transition to the Administrator — its only GitHub interaction; it never calls `gh` directly. Skips silently if the service is unreachable.

`CLAUDE.md`'s `## Stack` section is the durable source of truth; the build/verify agents gate on it directly.

Use the Agent tool with `subagent_type: stack-picker`. Pass `$ARGUMENTS` as the agent's initial message.
