---
description: Implement an approved tech story via the developer subagent
argument-hint: <story_id, e.g. us_example_feature>
---

Invoke the `developer` subagent. The user wants to implement:

$ARGUMENTS

The subagent will:
1. Verify the user story is at `output/user_stories/$ARGUMENTS.md` and the tech story is at `output/tech_stories/$ARGUMENTS.md` (both approved).
2. Verify `CLAUDE.md` Stack section is filled in. If not, abort.
3. Produce an implementation plan (files, migrations, tests by AC).
4. Write failing tests first, then implement, then self-check.
5. Run lint + typecheck + tests. Only commit if all green.
6. Move the tech story from `output/tech_stories/` to `work_in_progress/code/` to signal "code written, awaiting test."

Use the Agent tool with `subagent_type: developer`. Pass `$ARGUMENTS` as the agent's initial message.
