---
description: One-time project bootstrap — wire the template to a product + GitHub board
argument-hint: "[product name] [gh owner] [owner/repo] [project number]"
---

Invoke the `init` subagent to bootstrap this SDLC template for a real product. Run this **once**, before any pipeline stage.

Any values supplied here are used as-is; the agent asks for whatever is missing:

$ARGUMENTS

The subagent will:
1. Pre-flight: check `gh` auth, `node`, and whether the template is already initialised.
2. Ask the **project type** — new product vs improvement to an existing platform — then collect the product name, GitHub owner, repo, and (existing platform only) Projects v2 board number.
3. Confirm once via a picker, then: replace `{{PRODUCT_NAME}}` across the repo; write `administrator/.env` with a generated `ADMIN_TOKEN`; start the Administrator and check `/healthz`.
   - **Existing platform:** also create the labels + project fields from `docs/v2_board_setup.md` on the existing repo/board now.
   - **New product:** defer repo/board/label creation. After you author the PRD, **re-run `/sdlc-init`** — it then calls the Administrator's `create_project` op to create the repo + board + labels and move everything into the new repo.
4. Report what ran, what was skipped, and the remaining manual steps.

It does **not** author domain content and does **not** pick the stack — that stays with `/sdlc-prd`, the human, and the dedicated `/sdlc-stack` step.

Use the Agent tool with `subagent_type: init`. Pass `$ARGUMENTS` as the agent's initial message.
