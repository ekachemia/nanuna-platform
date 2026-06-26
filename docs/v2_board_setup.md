# V2 Board Setup: Labels and Project Fields

**Run this once, by a human, before any agent touches the repository.**

---

## 1. Why this matters — GitHub Projects as SSOT

In V2 the GitHub Projects board is the **single source of truth** for every issue's stage, lane, and assignment. Repository files never encode stage; file location is no longer a state machine. Every agent reads stage from the board and writes transitions back to it via `gh`. If the board vocabulary (labels, fields) is not initialised exactly as specified here, agents will fail loudly rather than silently guess.

> **Note on V1 → V2 changes:**
> - `stage:blocked` is **new** in V2. It is the loop-escalation target when an agent gets stuck and cannot resolve a conflict on its own.
> - `stage:backlog` is **removed** in V2. Issues that would previously have sat at `stage:backlog` now go straight onto the board at `stage:prd` or `stage:epic` with Status `Todo`. Any reference to `backlog` in this repo is historical only.

---

## 2. Label vocabulary

Labels are the **canonical vocabulary**. Agents reference them by exact name. Auto-creation is forbidden (see §5).

### 2a. Stage labels

One `stage:*` label must be present on every issue at all times. Transitions are made by agents via `gh issue edit --remove-label … --add-label …`.

| Label | Purpose |
|---|---|
| `stage:prd` | Product requirements — raw idea, not yet groomed into an epic |
| `stage:epic` | Epic defined, stories not yet BA'd |
| `stage:ba` | Business analysis in progress |
| `stage:stack` | **New in V2.** Stack decision — a one-time global gate between BA and UX |
| `stage:ux` | UX design in progress |
| `stage:tech` | Technical architecture in progress |
| `stage:dev` | Implementation in progress |
| `stage:test` | QA / tester agent running |
| `stage:security` | Security review in progress |
| `stage:blocked` | **New in V2.** Loop-escalation: agent cannot proceed without human input |
| `stage:done` | All stages complete; issue closed |

### 2b. Lane labels

One `lane:*` label is set when the issue is scoped to a specific engineering track. Not all issues require a lane label.

| Label | Purpose |
|---|---|
| `lane:be` | Back-end work |
| `lane:fe` | Front-end work |

### 2c. Type labels

Every issue carries exactly one `type:*` label.

| Label | Purpose |
|---|---|
| `type:epic` | Groups a set of user stories |
| `type:user-story` | A single deliverable feature or behaviour |
| `type:context` | The single pinned, auto-maintained "📋 Project Context" issue |

### 2d. Marker labels

These labels are not mutually exclusive with stage/lane/type labels; they add orthogonal signals.

| Label | Purpose |
|---|---|
| `dropped` | Story removed from scope; epic-close check ignores it |
| `security-required` | Story must pass a security-review stage before `stage:done` |

### 2e. MVP roadmap labels

Set by the Scorer (`/sdlc-score`) on **epic** issues via the Administrator's `set_mvp_wave` op. Exactly one per epic once scored; they encode the release wave from `docs/mvp_roadmap.md`.

| Label | Purpose |
|---|---|
| `mvp:mvp` | Ships in the MVP wave |
| `mvp:wave-2` | Second release wave |
| `mvp:wave-3` | Third release wave |

### 2f. Service labels

`service:<name>` labels identify which product service owns an issue. These are **project-specific** and are created by the human administrator once the service decomposition is defined in `context/service_mapping.md`. Enumerate one label per service (e.g. `service:identity`, `service:billing`). Agents never create service labels.

---

## 3. `gh label create` — copy-paste block

Run the commands below from the repository root. Replace `<GH_OWNER>/<REPO>` with your actual org/user and repository name if `gh` does not pick it up automatically from the remote.

```bash
# ── Stage labels (blue-grey family) ──────────────────────────────────────────
gh label create "stage:prd"      --color "5B8DB8" --description "Raw product idea, not yet groomed"
gh label create "stage:epic"     --color "4A7FA5" --description "Epic defined, stories awaiting BA"
gh label create "stage:ba"       --color "3A7CA5" --description "Business analysis in progress"
gh label create "stage:stack"    --color "35708F" --description "Stack decision gate (between BA and UX)"
gh label create "stage:ux"       --color "2D6E92" --description "UX design in progress"
gh label create "stage:tech"     --color "1F607F" --description "Technical architecture in progress"
gh label create "stage:dev"      --color "12516C" --description "Implementation in progress"
gh label create "stage:test"     --color "0A3D52" --description "QA / tester agent running"
gh label create "stage:security" --color "063045" --description "Security review in progress"
gh label create "stage:blocked"  --color "D93F0B" --description "Loop-escalation: blocked, needs human input (new in V2)"
gh label create "stage:done"     --color "0E8A16" --description "All stages complete"

# ── Lane labels (teal family) ─────────────────────────────────────────────────
gh label create "lane:be" --color "0075CA" --description "Back-end work"
gh label create "lane:fe" --color "00B4D8" --description "Front-end work"

# ── Type labels (purple family) ───────────────────────────────────────────────
gh label create "type:epic"        --color "6F42C1" --description "Groups a set of user stories"
gh label create "type:user-story"  --color "9B59B6" --description "Single deliverable feature or behaviour"
gh label create "type:context"     --color "5319E7" --description "Pinned auto-maintained project context issue"

# ── MVP roadmap labels (set by the Scorer on epics) ──────────────────────────
gh label create "mvp:mvp"    --color "0E8A16" --description "MVP roadmap: ships in the MVP wave"
gh label create "mvp:wave-2" --color "FBCA04" --description "MVP roadmap: second release wave"
gh label create "mvp:wave-3" --color "D4C5F9" --description "MVP roadmap: third release wave"

# ── Marker labels (amber/warning) ────────────────────────────────────────────
gh label create "dropped"            --color "E4A400" --description "Removed from scope; ignored in epic-close check"
gh label create "security-required"  --color "E99700" --description "Story must pass security review before done"
```

> **Service labels** — add one per service after your service decomposition is final, e.g.:
> ```bash
> gh label create "service:identity" --color "FBCA04" --description "Identity service"
> gh label create "service:billing"  --color "FBCA04" --description "Billing service"
> ```

---

## 4. GitHub Projects v2 — field recipe

After creating the labels, set up the project board fields. All `gh project` commands use the placeholders `<GH_OWNER>` and `<PROJECT_NUMBER>` — substitute your values.

### 4a. Discover existing fields

```bash
gh project field-list <PROJECT_NUMBER> --owner <GH_OWNER> --format json | jq '.fields[] | {id, name, type}'
```

Note the returned ids. The built-in `Assignees`, `Labels`, `Milestone`, `Repository`, and `Title` fields are already present; you do not recreate them.

### 4b. Create the `Status` single-select field

This is the primary kanban axis. Options must be **exactly** `Todo`, `In Progress`, and `Done`.

```bash
gh project field-create <PROJECT_NUMBER> --owner <GH_OWNER> \
  --name "Status" \
  --data-type "SINGLE_SELECT" \
  --single-select-options "Todo,In Progress,Done"
```

After creation, re-run `field-list` to capture the field id and option ids — agents need these to set Status values programmatically.

### 4c. Mirror `stage` as a single-select project field

Having `stage` as a project field (in addition to the label) lets you group or filter columns by stage on the board.

```bash
gh project field-create <PROJECT_NUMBER> --owner <GH_OWNER> \
  --name "Stage" \
  --data-type "SINGLE_SELECT" \
  --single-select-options "prd,epic,ba,stack,ux,tech,dev,test,security,blocked,done"
```

### 4d. Mirror `lane` as a single-select project field

```bash
gh project field-create <PROJECT_NUMBER> --owner <GH_OWNER> \
  --name "Lane" \
  --data-type "SINGLE_SELECT" \
  --single-select-options "be,fe"
```

### 4e. Verify field creation

```bash
gh project field-list <PROJECT_NUMBER> --owner <GH_OWNER> --format json | jq '.fields[].name'
```

Expected output includes at minimum: `"Status"`, `"Stage"`, `"Lane"`.

### 4f. Every agent-created issue must

When any agent calls `gh issue create`, it MUST immediately:

1. **Assign to `@me`** — include `--assignee @me`. Never hardcode a GitHub handle.
2. **Add to the project** — `gh project item-add <PROJECT_NUMBER> --owner <GH_OWNER> --url <issue-url>` and capture the returned item id.
3. **Set Status to `Todo`** — using the field id and option id discovered from `field-list`:
   ```bash
   gh project item-edit --project-id <PROJECT_ID> --id <ITEM_ID> \
     --field-id <STATUS_FIELD_ID> --single-select-option-id <TODO_OPTION_ID>
   ```
   > **Obtaining `<PROJECT_ID>`:** `PROJECT_ID` is the GraphQL node id (not the project number). Run `gh project list --owner <GH_OWNER> --format json` and read the `id` field of the matching project row.
4. **Set Stage** — similarly, set the `Stage` field to the appropriate option.

Skipping any step produces orphan issues — unassigned, off-board, or with stale status.

---

## 5. Agents NEVER create labels

> **Hard rule:** agents NEVER call `gh label create`. If a label required by the vocabulary above is absent when an agent runs, the agent **fails loudly** (logs the missing label name and exits non-zero). It never silently falls back, creates the label itself, or continues without it.
>
> The human administrator is responsible for running §3 once before any agent is invoked. If you add a new service, run the appropriate `gh label create "service:<name>"` command manually before starting work on that service's stories.

---

## 6. Quick-reference checklist

Run this to confirm all required labels exist before starting the pipeline:

```bash
gh label list --limit 100 --json name | jq -r '.[].name' | sort
```

Expected labels (minimum set — service labels not shown):

```
dropped
lane:be
lane:fe
mvp:mvp
mvp:wave-2
mvp:wave-3
security-required
stage:ba
stage:blocked
stage:dev
stage:done
stage:epic
stage:prd
stage:security
stage:stack
stage:tech
stage:test
stage:ux
type:context
type:epic
type:user-story
```
