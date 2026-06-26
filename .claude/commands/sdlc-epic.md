---
description: Form epics + their user stories. Top-down from the PRD by default; bottom-up from a raw file when one is named.
argument-hint: "(none = from PRD) | <filename in backlog/raw/> | all"
---

Invoke the `epic-curator` subagent. The user wants to curate:

$ARGUMENTS

The subagent will:
1. **Choose the source:** no argument (or `from-prd`) → **top-down** from `context/prd.md`; a `<filename>` or `all` → **bottom-up** from `backlog/raw/`.
2. **Top-down (default):** read `context/prd.md` §High-level capabilities, **form epics first**, then **generate the user stories under each epic** (recording `derived_from: <capability>` and writing a re-runnable record to `backlog/raw/from_prd.md`). **Bottom-up:** parse the named raw file(s) (tolerant of format variations).
3. Classify each story by phase, side, canonical role, entities touched, service ownership, confidence.
4. Refine the epic grouping. Target 3–10 stories per epic.
5. Flag duplicates (interactive merge decisions via AskUserQuestion) and conflicts with `business_logic.md` (as Open Questions, not silent fixes).
6. Write `backlog/epics/epic_<slug>.md` per epic — each with frontmatter, theme, proposed stories (with **Confidence** AND **Service** trailers — strict), and a fully traceable "Logic of combination" section.
7. Auto-update `context/service_documentations/<service>.md` (append-only) with new entities/workflows the epic mentions.
8. **Administrator handoff (Phase 5C):** after an `AskUserQuestion` approval gate, emit `register_epic` + `register_story` transition requests to the Administrator service (`http://localhost:8787/transition`) — one per epic and one per proposed story. The Administrator is the only writer to GitHub; the curator never calls `gh` directly.

Use the Agent tool with `subagent_type: epic-curator`. Pass `$ARGUMENTS` as the agent's initial message.
