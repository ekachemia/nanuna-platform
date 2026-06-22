---
description: Verify a build-engine's work via the verify-engine subagent (parameterized per layer)
argument-hint: <story_id> <layer>   — e.g. us_example_feature be
---

# sdlc-verify

Invoke the `verify-engine` subagent. Arguments: `$ARGUMENTS` (format: `<story_id> <layer>`).

Parse `$ARGUMENTS` to extract `STORY_ID` (first token) and `LAYER` (second token, must be `be` or `fe`).

## Serial BE→FE order (required reading before running)

```
dev(be)  →  verify(be) merges  →  dev(fe) against merged backend  →  verify(fe) merges
```

**Always verify and merge `be` before verifying `fe` for a given story.** The verify engine will abort if the backend PR is not merged.

## What the verify engine will do

1. Read `stories/<story_id>/spec.md` and `stories/<story_id>/tech.md` (Test Charter is the primary input).
2. Build a coverage matrix: every AC, EDGE, and Test Charter item mapped to a test.
3. Fill gaps using `designing-test-cases`, `writing-concurrency-tests` (be), `eliminating-flaky-tests`.
4. Run the full suite.
5. Categorize any failure: code bug / test bug / story ambiguity / design ambiguity / flaky / golden.
6. Write/update `stories/<story_id>/test_plan.md`.
7. On **green**: call `gate_merge` on the Administrator, then `gh pr merge` (sanctioned git op), then `advance {from: test, to: done}`.
8. On **failure**: increment the loop counter in `test_plan.md` frontmatter, emit `advance {from: test, to: dev}` with the round number. The Administrator's loop guard escalates to `stage:blocked` after `MAX_ROUNDS`.

## Loop counter

The verify engine tracks feedback-loop rounds in `stories/<story_id>/test_plan.md` (`loop_counter` frontmatter). Each `verify→dev` emission increments this counter and includes it in the `summary` field sent to the Administrator. If the Administrator returns `{status:"escalated"}`, the story is now `stage:blocked` — human intervention required.

## Never

The verify engine never modifies product code. If it finds a code bug, it documents it and sends the story back to the build engine.

## Usage examples

```
/sdlc-verify us_org_signup be      # verify backend (and merge on green)
/sdlc-verify us_org_signup fe      # verify frontend (after be is merged)
```

Use the Agent tool with `subagent_type: verify-engine`. Pass the full `$ARGUMENTS` string as the agent's initial message, prefixed with the resolved story_id and layer.
