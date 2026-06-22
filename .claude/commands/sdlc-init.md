---
description: One-time project bootstrap — wire the template to a product + GitHub board
argument-hint: "[product name] [gh owner] [owner/repo] [project number]"
---

Invoke the `init` subagent to bootstrap this SDLC template for a real product. Run this **once**, before any pipeline stage.

Any values supplied here are used as-is; the agent asks for whatever is missing:

$ARGUMENTS

The subagent will:
1. Pre-flight: check `gh` auth, `node`, and whether the template is already initialised.
2. Collect the product name, GitHub owner, repo, and Projects v2 board number (asking only for what wasn't passed above).
3. Confirm once via a picker, then: replace `{{PRODUCT_NAME}}` across the repo; write `administrator/.env` with a generated `ADMIN_TOKEN`; create the labels + project fields from `docs/v2_board_setup.md`; start the Administrator and check `/healthz`.
4. Report what ran, what was skipped, and the remaining manual steps (fill `context/`, pick the stack, shakedown).

It does **not** author domain content and does **not** pick the stack — that stays with `/sdlc-prd`, the human, and the dedicated `/sdlc-stack` step.

Use the Agent tool with `subagent_type: init`. Pass `$ARGUMENTS` as the agent's initial message.
