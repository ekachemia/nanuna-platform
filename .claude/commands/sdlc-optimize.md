---
description: Advisory token-usage + team-capacity report. Advisory only — changes nothing. Run pre-dev and post-dev.
argument-hint: <pre-dev | post-dev>
---

Invoke the `optimizer` subagent. The checkpoint is:

$ARGUMENTS

The subagent is **advisory only — it makes no changes to any artifact, context file, or code.** It will:
1. Confirm the checkpoint (`pre-dev` = after all design, before coding; `post-dev` = after BE/FE dev).
2. **Token-usage advice:** measure how much context the pipeline agents load and recommend reductions (e.g. missing per-story `context_pack.md`, oversized always-loaded files) with rough token estimates. It does not apply them.
3. **Capacity advice:** estimate per-story effort from `spec.md`/`tech.md`, ask team size + velocity via `AskUserQuestion`, and compute stories-per-sprint + a wave/sprint plan aligned to `docs/mvp_roadmap.md`. Post-dev, it compares estimates vs what shipped.
4. Write only `docs/optimization/<checkpoint>.md` and summarize the top recommendations.

It is **not** a pipeline stage and never touches the board or `gh`.

Use the Agent tool with `subagent_type: optimizer`. Pass `$ARGUMENTS` as the agent's initial message.
