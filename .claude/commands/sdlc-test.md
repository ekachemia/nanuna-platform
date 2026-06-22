---
description: Verify a developer's work via the tester subagent
argument-hint: <story_id, e.g. us_example_feature>
---

Invoke the `tester` subagent. The user wants to verify:

$ARGUMENTS

The subagent will:
1. Verify the tech story is in `work_in_progress/code/` (indicating dev is done).
2. Read the recent code change for this story.
3. Build a coverage matrix: every AC, EDGE, RISK, and the golden tests (your `business_logic.md` hardest-edge-cases / golden-races section).
4. Add any missing tests.
5. Run the full suite.
6. Categorize any failures (code bug / test bug / story ambiguity / design ambiguity / flaky / golden failure).
7. Write `work_in_progress/test_plans/$ARGUMENTS.md` with the matrix and results.
8. On all-green: move tech story to `output/code/` and test plan to `output/test_plans/`.

Use the Agent tool with `subagent_type: tester`. Pass `$ARGUMENTS` as the agent's initial message.
