---
description: Run the UX Planner for a story — quick per-story app_map gate + optional batch re-synthesis
argument-hint: <story_id>  (e.g. us_org_signup) [  synthesize]
---

Invoke the `ux-planner` subagent. The story to process is:

$ARGUMENTS

The subagent will:
1. Read `ux/app_map.md`, `ux/batches/README.md`, the open batch (if any), and `stories/us_<slug>/spec.md`.
2. Run the batch lifecycle: find or create the open batch, append the story's flat screens, check synthesis threshold (≥ 5 stories).
3. Run Mode 1 — Quick Pass: check whether the story's screens fit the existing app_map (nav, routes, journeys, screen names, endpoints). Resolve conflicts interactively.
4. If synthesis is triggered (≥ 5 stories in batch, or "synthesize" in the arguments above, or human requests it): run Mode 2 — Batch Re-synthesis, present the summary, require ✋ approval, then write the updated `ux/app_map.md` and mark the batch synthesized.
5. Write `stories/us_<slug>/ux.md` (the per-story UX delta).
6. Emit `advance(story, ux→tech)` to the Administrator service via `curl http://localhost:8787/transition`.

Use the Agent tool with `subagent_type: ux-planner`. Pass the story id above as the agent's initial message.
