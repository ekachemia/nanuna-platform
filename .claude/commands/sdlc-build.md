---
description: Implement an approved tech story via the build-engine subagent (parameterized per layer)
argument-hint: <story_id> <layer>   — e.g. us_example_feature be
---

# sdlc-build

Invoke the `build-engine` subagent. Arguments: `$ARGUMENTS` (format: `<story_id> <layer>`).

Parse `$ARGUMENTS` to extract `STORY_ID` (first token) and `LAYER` (second token, must be `be` or `fe`).

## Serial BE→FE order (required reading before running)

```
dev(be)  →  verify(be) merges  →  dev(fe) against merged backend  →  verify(fe) merges
```

**Always run `be` before `fe` for a given story.** The build engine will abort if you try to build `fe` before the backend is merged.

## What the build engine will do

1. Read `stories/<story_id>/spec.md` and `stories/<story_id>/tech.md` as immutable contracts.
2. Verify stack is set in `CLAUDE.md` and the story is in the correct state.
3. Create branch `feat/<story_id>` (be) or `feat/fe_<story_id>` (fe).
4. Write failing tests first (one per AC), then implement, AC by AC.
5. Apply layer-specific mechanical gates:
   - **be:** audit logs on status/money/permission mutations; tenant-scoped queries; no cross-schema SQL.
   - **fe:** no raw hex/literals; i18n strings; all required UI states; behavior-over-snapshot tests.
6. Run lint + typecheck + tests. Self-check against spec.
7. Open a PR (`gh pr create` — the one sanctioned `gh` call in the engine).
8. Emit two transition requests to the Administrator:
   - `advance {from: dev, to: test}` with the PR URL
   - `set_lane {lane: be|fe}`

## Hard stops

Any story↔design contradiction, impossible design, undeclared dependency, or seam break causes the engine to emit `advance {from: dev, to: tech}` (design→upstream) to the Administrator and stop with a clear explanation.

## Usage examples

```
/sdlc-build us_org_signup be      # implement backend
/sdlc-build us_org_signup fe      # implement frontend (after be is merged)
```

Use the Agent tool with `subagent_type: build-engine`. Pass the full `$ARGUMENTS` string as the agent's initial message, prefixed with the resolved story_id and layer so the engine knows its parameters.
