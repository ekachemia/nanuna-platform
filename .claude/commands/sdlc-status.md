---
description: Show the current state of every story in the SDLC pipeline
---

Survey the SDLC state and report. File location is canonical — group by directory.

Steps:

1. Inventory files:
   - `work_in_progress/backlog/raw/*.md` — count
   - `work_in_progress/backlog/epics/*.md` — count
   - `work_in_progress/user_stories/*.md` — extract `story_id`, `title`, `complexity`, `created_at`
   - `output/user_stories/*.md` — extract same
   - `work_in_progress/tech_stories/*.md` — extract `story_id`, `verdict`, `complexity`
   - `output/tech_stories/*.md` — extract same
   - `work_in_progress/code/*.md` — extract `story_id`
   - `output/code/*.md` — extract same
   - `work_in_progress/test_plans/*.md` — extract `story_id`
   - `output/test_plans/*.md` — extract same

2. For each unique `story_id`, determine the **current stage** based on file location (which directory contains the tracker for that story):

   | File location | Current stage |
   |---|---|
   | `work_in_progress/user_stories/<id>.md` | BA done, awaiting human approval |
   | `output/user_stories/<id>.md` (no tech story yet) | Ready for Tech |
   | `work_in_progress/tech_stories/<id>.md` | Tech done, awaiting human approval |
   | `output/tech_stories/<id>.md` (no code yet) | Ready for Dev |
   | `work_in_progress/code/<id>.md` | Dev done, awaiting Test |
   | `output/code/<id>.md` | Tests green, awaiting merge |
   | Tech story `verdict: needs_spec_revision` | BA stage reopened |
   | Tech story `verdict: blocked-on-stack` | Blocked on stack |
   | Tech story `verdict: needs_architecture_review` | Blocked on service decomposition |

3. Print a table grouped by stage:

```
{{PRODUCT_NAME}} SDLC — pipeline status

▸ Backlog
  Raw story files            3
  Epics                      23

▸ BA done (awaiting approval)                     1
  us_example_feedback_rating      small    2026-05-24

▸ Ready for Tech                                  2
  us_example_favorites            small    2026-05-26
  us_example_pause_item           medium   2026-05-25

▸ Tech done (awaiting approval)                   0

▸ Ready for Dev                                   1
  us_pick_product_stack           large    2026-05-22

▸ Dev done (awaiting Test)                        0

▸ Tests green (awaiting merge)                    1
  us_example_amend_text           medium   2026-05-20

▸ Blocked / needs revision                        1
  us_example_multi_currency       large    2026-05-18  (blocked-on-stack)

Totals: 6 stories
```

4. After the table, suggest the next action for each story awaiting human input:

```
Awaiting your action:
  - us_example_feedback_rating: review at work_in_progress/user_stories/. If approved, `mv` to output/user_stories/, then `/sdlc-tech us_example_feedback_rating`
  - us_example_pause_item: review at work_in_progress/tech_stories/. If approved, `mv` to output/tech_stories/, then `/sdlc-dev us_example_pause_item`
  - us_example_amend_text: review and merge
```

Read the files directly with Read and Glob. Don't shell out unless you need to (e.g., a quick `git log`).
