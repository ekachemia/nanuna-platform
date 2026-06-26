---
description: Show the current state of every story in the SDLC pipeline (reads GitHub Projects board — never writes)
---

> **READ-ONLY.** This command reads board state via `gh`. It never calls the Administrator service, never creates or modifies labels, issues, or project items, and never moves files.

---

## Pre-flight: check board is configured

Before reading the board, verify `GH_OWNER` and `PROJECT_NUMBER` are set in `administrator/.env` (or in shell env). If either is absent, print:

```
Board not configured: GH_OWNER and PROJECT_NUMBER must be set (see administrator/README.md).
V2 has no folder fallback — stage state lives exclusively on the board.
```

…and stop. Do not fall back to counting files in `work_in_progress/` or `output/` — those directories no longer encode pipeline state in V2.

---

## Gather board data (read-only `gh`)

Run these two commands. Replace `<GH_OWNER>` and `<PROJECT_NUMBER>` with values from `administrator/.env`.

```bash
# 1. All project items — includes Stage and Lane field values
gh project item-list <PROJECT_NUMBER> --owner <GH_OWNER> --limit 200 --format json

# 2. All open issues with their labels (backup / cross-check)
gh issue list --state all --limit 200 --json number,title,state,labels,url
```

Parse each issue's `stage:*` label (exactly one must be present) and optional `lane:*` label from the project item or the issue labels. Group by `stage`, then by `lane` within each stage.

---

## Render the stage × lane dashboard

Print a table in this format. For each stage, show a count broken down by lane where applicable. Epics use `stage:epic` and have no lane; user stories may have `lane:be`, `lane:fe`, or no lane yet.

```
{{PRODUCT_NAME}} SDLC — pipeline status  (board: <GH_OWNER> / project <PROJECT_NUMBER>)

Stage          BE    FE   (no lane)   Total
──────────────────────────────────────────
prd             0     0       2           2
epic            —     —       1           1
ba              1     0       0           1
stack           —     —       0           0
ux              0     1       0           1
tech            2     1       0           3
dev             1     0       0           1
test            0     1       0           1
security        0     0       0           0
done            3     2       1           6
──────────────────────────────────────────
Totals          7     5       4          16

⚠  BLOCKED (needs human input): 1
   #42  us_payment_retry  (lane:be)  — agent loop exceeded MAX_ROUNDS
```

Display `stage:blocked` issues as a prominent warning section, listing each issue's number, title, and lane so the human can action them immediately.

---

## Per-stage story listing

After the summary table, list individual issues grouped by stage (skip `stage:done` unless `--verbose` is passed). For each issue show: issue number, title, lane, and URL.

```
▸ stage:ba (1)
  #17  us_org_signup  [lane:be]  https://github.com/<GH_OWNER>/<REPO>/issues/17

▸ stage:tech (3)
  #19  us_billing_setup     [lane:be]  https://...
  #22  us_profile_avatar    [lane:fe]  https://...
  #25  us_email_verify      [lane:be]  https://...

▸ stage:dev (1)
  #30  us_dashboard_cards   [lane:fe]  https://...
```

---

## Awaiting human action

After the per-stage listing, print next-action prompts for stages that require human approval or intervention:

| Stage at | Prompt |
|---|---|
| `stage:blocked` | "Unblock manually: remove `stage:blocked`, reassign, and restart the relevant agent." |
| `stage:ba` | "BA complete — if the stack isn't chosen yet, run `/sdlc-stack` (the gate before UX); otherwise advance: POST advance from=ba to=ux." |
| `stage:ux` | "UX complete — advance: POST advance from=ux to=tech. (Run `/sdlc-score` once after UX to set the MVP roadmap.)" |
| `stage:tech` | "Tech design complete — run `/sdlc-tech-review <story>` for the independent design review; it advances tech→dev on a clean pass. Tech does not self-advance." |

Print the specific issue numbers and titles alongside each prompt.

---

## Error handling

- If `gh` is not authenticated, print the `gh auth status` command and exit.
- If a `stage:*` label is missing from an issue, flag it: `Issue #<N> has no stage: label — add one via the Administrator or gh issue edit`.
- If `PROJECT_NUMBER` / `GH_OWNER` are set but the project board returns 0 items, print: `Board is empty or project number / owner is wrong. Run: gh project item-list <PROJECT_NUMBER> --owner <GH_OWNER> --format json to verify.`
