# Administrator Service

> **This service is the ONLY writer to GitHub.**

Every SDLC agent emits a typed *transition request* to this service over HTTP.  
The Administrator executes the corresponding `gh` sequence and returns a structured JSON response.  
No agent calls `gh` directly.

---

## How to run

```bash
# 1. Copy the example and fill in your values
cp administrator/.env.example administrator/.env
$EDITOR administrator/.env

# 2. Source the env and start the service
set -a; source administrator/.env; set +a
node administrator/server.mjs
```

The service listens on `ADMIN_PORT` (default `8787`). It requires `gh` to be authenticated in the environment it runs in (run `gh auth status` to verify).

Health check:
```bash
curl http://localhost:8787/healthz
# {"status":"ok"}
```

---

## Configuration (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_PORT` | `8787` | Port the HTTP server listens on |
| `GH_OWNER` | _(required)_ | GitHub org or user that owns the repo and project board |
| `GH_REPO` | _(recommended)_ | Repository name **only**, no owner prefix (e.g. `cargo-platform`). Interpolated as `${GH_OWNER}/${GH_REPO}`. If unset, the service resolves it once via `gh repo view`. |
| `PROJECT_NUMBER` | _(required)_ | Integer project board number (from the board URL) |
| `ADMIN_TOKEN` | _(required)_ | Secret bearer token agents must send; generate with `openssl rand -hex 32` |
| `MAX_ROUNDS` | `3` | Maximum feedback-loop rounds before escalating to `stage:blocked` |

---

## Authentication

Every `POST /transition` request must include:

```
Authorization: Bearer <ADMIN_TOKEN>
```

Requests without a valid token are rejected with `401`.

---

## Request envelope

All operations use the same JSON envelope. See the canonical schema:

```
administrator/transition_request.schema.json
```

Shape:

```jsonc
{
  "op":              "<operation>",       // required — see operation table below
  "idempotency_key": "<uuid or hash>",    // required — for deduplication
  "story_id":        "us_<slug>",         // required by most ops
  "epic_id":         "epic_<slug>",       // required by register_epic, register_story, epic_close_check
  "from":            "<stage>",           // required by advance
  "to":              "<stage>",           // required by advance
  "lane":            "be|fe",             // required by set_lane
  "sensitive":       true|false,          // required by flag_security
  "requester":       "<github-login>",    // required on all ops
  "artifact_link":   "<url>",             // optional — artifact URL (advance)
  "pr_link":         "<url>",             // required by gate_merge; optional on advance
  "summary":         "<text>",            // optional — issue body section text (and section content for update_context)
  "section":         "<name>",            // required by update_context — one of the context sections
  "wave":            "mvp|wave-2|wave-3", // required by set_mvp_wave
  "repo":            "<repo-name>",       // required by create_project
  "description":     "<text>",            // optional — repo description (create_project)
  "private":         true|false           // optional — repo visibility, default true (create_project)
}
```

Valid `stage` values: `prd`, `epic`, `ba`, `stack`, `ux`, `tech`, `dev`, `test`, `security`, `blocked`, `done`.

Valid `update_context` sections: `Problem`, `Capabilities`, `Stack`, `Epics`, `MVP roadmap`, `Decisions`.

---

## Operation table

| Op | Required fields (beyond `op`, `idempotency_key`) | What it does |
|---|---|---|
| `register_epic` | `epic_id`, `requester` | Creates a GitHub issue with labels `type:epic`, `stage:epic`, `service:<x>` (if supplied); adds to project board; sets Status=Todo; assigns `@me`. |
| `register_story` | `story_id`, `epic_id`, `requester` | Creates a user-story issue with labels `type:user-story`, `stage:ba` (no lane); body seeded with `## BA spec` and `## Tech design` sections; adds to project board; Status=Todo; assigns `@me`. **Links it as a native GitHub sub-issue of the parent epic** (GraphQL `addSubIssue`); falls back to a link comment if the API call fails. Response includes `nested: true\|false`. |
| `advance` | `story_id`, `from`, `to`, `requester` | Flips `stage:` label from→to; updates project Status; appends `summary` to the matching body section (`BA spec` or `Tech design`); posts a comment with `artifact_link` and `pr_link`. |
| `set_lane` | `story_id`, `lane`, `requester` | Removes the other `lane:*` label (if present) and adds `lane:<be\|fe>`. |
| `flag_security` | `story_id`, `sensitive`, `requester` | Adds `security-required` label when `sensitive=true`; removes it when `false`. |
| `gate_merge` | `story_id`, `pr_link`, `requester` | Runs `gh pr checks <pr_link>`; returns `{allowed:true}` only when every check is green; otherwise returns `{allowed:false, failing:[...]}`. |
| `epic_close_check` | `epic_id`, `requester` | Lists sibling user-story issues; if all are `stage:done` or carry `dropped`, closes the epic issue and sets its project Status=Done; otherwise returns which stories remain open. |
| `register_context` | `requester` | Creates the single pinned `📋 Project Context` issue (label `type:context`) with empty sections; pins it; adds it to the board. Idempotent — returns `{status:"noop"}` if one already exists. |
| `update_context` | `section`, `summary`, `requester` | Overwrites one named section (`Problem` / `Capabilities` / `Stack` / `Epics` / `MVP roadmap` / `Decisions`) of the context issue with `summary`. Auto-creates the context issue first if absent. This is how the PRD, Curator, Stack, Scorer, and Tech agents keep the context issue fresh. |
| `set_mvp_wave` | `epic_id`, `wave`, `requester` | Tags an **epic** issue with exactly one `mvp:<wave>` label (`mvp` / `wave-2` / `wave-3`), removing any other `mvp:*` first. Emitted by the Scorer. |
| `create_project` | `repo`, `requester` | **New-project bootstrap.** Runs `gh repo create <GH_OWNER>/<repo>` (private by default), creates a Projects v2 board, and seeds the canonical labels + Status/Stage/Lane fields. Returns `{repo_url, project_number}`. Refuses if the repo already exists. The operator must persist `GH_REPO`/`PROJECT_NUMBER` into `.env` and restart. **Only for genuinely new products** — an improvement to an existing platform reuses its repo. |

---

## Robustness rules

### Read-before-write idempotency

Every mutating op queries the issue's current state before writing. If the `advance` op finds the issue already at the target stage, it returns `{status:"noop"}` without touching GitHub. This makes retried requests safe.

> **Note on `idempotency_key`:** The `idempotency_key` field is presence-validated (required on every request) but is **not** stored or compared across requests. True request-level deduplication — where a second call with the same key returns the cached first response without re-executing `gh` — is **not implemented**. The only idempotency guard is `advance`'s read-before-write noop described above. See [Known limitations](#known-limitations).

### Loop guard (feedback-loop escalation)

When an `advance` op represents a feedback loop back to `dev` (i.e. `from` ∈ `{test, security}` and `to == dev`), the Administrator:

1. Reads the current round count from the **most recent** `loop:<n>` comment on the issue.
2. Increments the count and records it as a new `loop:<n>` comment.
3. If the new count exceeds `MAX_ROUNDS` (default 3), it **escalates**: flips the stage to `blocked` instead of `dev`, posts a comment of the form "completing round `<newRound>` would exceed MAX_ROUNDS (`<MAX_ROUNDS>`)", and returns `{status:"escalated"}`.

The human must manually unblock the issue (remove the `stage:blocked` label and reassign) before the pipeline can continue.

#### Lane-change resets the loop counter

In the V2 serial build, the backend lane hands off to the frontend lane via `set_lane(be→fe)` when the BE verify passes. This begins a fresh dev/verify cycle for the frontend and should not consume any of the BE's retry budget.

When `set_lane` is called with a lane that **differs** from the issue's current `lane:*` label (a lane change), the Administrator posts a `loop:0` comment immediately after flipping the lane label. Because `readLoopCounter` uses the most-recent `loop:<n>` comment (not the maximum), this genuinely resets the effective count to 0. The next `test→dev` advance then computes round 1 against a fresh budget.

When `set_lane` is called with the **same** lane that is already set (e.g. the build engine re-runs within a lane after a within-lane verify→dev failure), no reset is posted — the within-lane retry count is preserved.

When `set_lane` is called and there is no prior `lane:*` label (first-ever lane assignment), no reset is posted either — the counter is already 0.

The response includes `"loop_reset": true|false` to indicate whether a reset was posted.

### Single-driver enforcement

Every mutating op that drives an *existing story or epic* (`advance`, `set_lane`, `flag_security`, `gate_merge`, `epic_close_check`, `set_mvp_wave`) checks that `requester` matches the issue's current GitHub assignee. If they differ, the service returns `409 Conflict` with a `single_driver` detail. This prevents two agents or two humans from simultaneously driving the same story. The creation ops (`register_epic`, `register_story`, `register_context`, `create_project`) and the shared-issue `update_context` op are exempt — they do not contend for a single driver.

### Label auto-creation is forbidden

If `gh` reports a missing label, the service surfaces a `502` error with the label name. It never calls `gh label create`. Run the label-setup commands in `docs/v2_board_setup.md` before starting the pipeline.

---

## Response format

All responses are `application/json`.

| Status | Body | Meaning |
|---|---|---|
| `200` | `{status, ...}` | Op succeeded |
| `200` | `{status:"noop"}` | Idempotent — already in target state |
| `200` | `{status:"escalated"}` | Loop guard triggered; story moved to `stage:blocked` |
| `200` | `{allowed:true}` | gate_merge: all checks green |
| `200` | `{allowed:false, failing:[...]}` | gate_merge: some checks failing |
| `400` | `{status:"error", detail}` | Validation failure (missing fields, bad op, bad stage) |
| `401` | `{status:"error", detail}` | Missing or invalid bearer token |
| `409` | `{status:"error", detail}` | Single-driver violation |
| `502` | `{status:"error", detail}` | `gh` command failed (stderr forwarded); or missing label |
| `503` | `{status:"error", detail}` | Service misconfigured (`GH_OWNER`/`PROJECT_NUMBER` not set) |

---

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/healthz` | None | Liveness check — returns `{status:"ok"}` |
| `POST` | `/transition` | Bearer | Execute a transition op |

---

## Implementation notes

- Runtime: Node 20, stdlib only (`node:http`, `node:child_process`). Zero npm dependencies.
- `gh` auth is held by the environment the service runs in — the service does not manage tokens.
- Project field ids and Status option ids are discovered at runtime via `gh project field-list` and cached in memory.
- The repo name comes from `GH_REPO` if set; otherwise it is resolved once via `gh repo view` and cached.

---

## Known limitations

These are accepted limitations of the reference implementation. Operators should be aware of them before deploying in production.

1. **`gh project item-list` is capped at `--limit 100`.** The `advance` and `epic_close_check` operations scan project items to update the board Status field. Issues past position 100 in the project will not be found by this scan, causing their board Status to go un-updated silently. On large boards, operators should either paginate manually or archive completed items to keep the active list under 100.

2. **Sub-issue linkage uses GitHub's native sub-issue API, with a comment fallback.** When `register_story` is called, the service links the story as a native sub-issue of the parent epic via the GraphQL `addSubIssue` mutation, so GitHub shows it as a child of the epic. If that call fails (older `gh`, or the API is unavailable on the plan), it falls back to a plain comment on the epic (`Sub-story registered: <url>`) and sets `nested: false` in the response. `epic_close_check` finds siblings by searching story bodies for `Parent epic: <epic_id>`, so it works regardless of which path was taken.

3. **`gh pr checks` parsing.** `gate_merge` prefers `gh pr checks <pr_link> --json name,state,bucket` and decides on the normalized `bucket` field (green-only: every check must be in the `pass` bucket). Because `gh pr checks` exits non-zero when checks are failing/pending, the op parses stdout regardless of exit code. If `--json` is unavailable (older `gh`), it falls back to parsing the tab-delimited `<name>\t<state>\t<link>` plain output, which is less stable across `gh` releases.

4. **`gh project item-add` JSON shape varies across `gh` versions.** The service attempts to extract the new item id from either `data.id` or `data.item.id` (whichever is present) because the response structure has differed between `gh` CLI versions. If neither field is present, the item is added to the board but its Status field is not set.

5. **`idempotency_key` is presence-validated only; request-level deduplication is not implemented.** A second request with the same `idempotency_key` is executed again — it is not short-circuited with a cached response. The only safe-retry guarantee is `advance`'s read-before-write noop.
