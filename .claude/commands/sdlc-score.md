---
description: Score the epics and produce the epic-level MVP roadmap (release waves). Run after UX.
argument-hint: "(no arguments)"
---

Invoke the `scorer` subagent to formulate the MVP roadmap. Run this **after UX**, as a batch pass over all epics (not per story).

The subagent will:
1. Read `context/prd.md` (scope + success metrics), every `backlog/epics/*.md`, the stories' `spec.md`/`ux.md`, and `ux/app_map.md`.
2. Score each **epic** on value / effort / risk and map cross-epic dependencies.
3. Assign epics to release waves — **MVP / Wave 2 / Wave 3** — honoring dependencies, confirming only genuine forks via `AskUserQuestion`.
4. Write `docs/mvp_roadmap.md` (scores table + waves + dependency notes + decisions log).
5. Tag each epic with its `mvp:<wave>` label via the Administrator's `set_mvp_wave` op (never `gh` directly), and refresh the context issue's roadmap section. Skips tagging silently if the service is unreachable — the doc is the source of truth.

Use the Agent tool with `subagent_type: scorer`. Pass `$ARGUMENTS` as the agent's initial message.
