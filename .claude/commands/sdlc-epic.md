---
description: Curate raw user stories from work_in_progress/backlog/raw/ into structured epics
argument-hint: <filename in work_in_progress/backlog/raw/ or "all">
---

Invoke the `epic-curator` subagent. The user wants to curate:

$ARGUMENTS

The subagent will:
1. Read `work_in_progress/backlog/raw/$ARGUMENTS` (or every file in that directory if `$ARGUMENTS` is `all`).
2. Parse each raw story (tolerant of format variations).
3. Classify each by phase, side, canonical role, entities touched, service ownership, confidence.
4. Cluster into epics. Target 3–10 proposed stories per epic.
5. Flag duplicates (interactive merge decisions via AskUserQuestion) and conflicts with `business_logic.md` (as Open Questions, not silent fixes).
6. Write `backlog/epics/epic_<slug>.md` per epic — each with frontmatter, theme, proposed stories (with **Confidence** AND **Service** trailers — strict), and a fully traceable "Logic of combination" section.
7. Auto-update `context/service_documentations/<service>.md` (append-only) with new entities/workflows the epic mentions.
8. **Administrator handoff (Phase 5C):** after an `AskUserQuestion` approval gate, emit `register_epic` + `register_story` transition requests to the Administrator service (`http://localhost:8787/transition`) — one per epic and one per proposed story. The Administrator is the only writer to GitHub; the curator never calls `gh` directly.

Use the Agent tool with `subagent_type: epic-curator`. Pass `$ARGUMENTS` as the agent's initial message.
