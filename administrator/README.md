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
  "summary":         "<text>"             // optional — appended to issue body section
}
```

Valid `stage` values: `prd`, `epic`, `ba`, `ux`, `tech`, `dev`, `test`, `security`, `blocked`, `done`.

---

## Operation table

| Op | Required fields (beyond `op`, `idempotency_key`) | What it does |
|---|---|---|
| `register_epic` | `epic_id`, `requester` | Creates a GitHub issue with labels `type:epic`, `stage:epic`, `service:<x>` (if supplied); adds to project board; sets Status=Todo; assigns `@me`. |
| `register_story` | `story_id`, `epic_id`, `requester` | Creates a sub-issue with labels `type:user-story`, `stage:ba` (no lane); body seeded with `## BA spec` and `## Tech design` sections; adds to project board; Status=Todo; assigns `@me`. Posts a link comment on the parent epic. |
| `advance` | `story_id`, `from`, `to`, `requester` | Flips `stage:` label from→to; updates project Status; appends `summary` to the matching body section (`BA spec` or `Tech design`); posts a comment with `artifact_link` and `pr_link`. |
| `set_lane` | `story_id`, `lane`, `requester` | Removes the other `lane:*` label (if present) and adds `lane:<be\|fe>`. |
| `flag_security` | `story_id`, `sensitive`, `requester` | Adds `security-required` label when `sensitive=true`; removes it when `false`. |
| `gate_merge` | `story_id`, `pr_link`, `requester` | Runs `gh pr checks <pr_link>`; returns `{allowed:true}` only when every check is green; otherwise returns `{allowed:false, failing:[...]}`. |
| `epic_close_check` | `epic_id`, `requester` | Lists sibling user-story issues; if all are `stage:done` or carry `dropped`, closes the epic issue and sets its project Status=Done; otherwise returns which stories remain open. |

---

## Robustness rules

### Read-before-write idempotency

Every mutating op queries the issue's current state before writing. If the `advance` op finds the issue already at the target stage, it returns `{status:"noop"}` without touching GitHub. This makes retried requests safe.

### Loop guard (feedback-loop escalation)

When an `advance` op represents a feedback loop back to `dev` (i.e. `from` ∈ `{test, security}` and `to == dev`), the Administrator:

1. Reads the current round count from `loop:<n>` comments on the issue.
2. Increments the count and records it as a new `loop:<n>` comment.
3. If the new count exceeds `MAX_ROUNDS` (default 3), it **escalates**: flips the stage to `blocked` instead of `dev`, posts a comment "Escalated to human after N rounds", and returns `{status:"escalated"}`.

The human must manually unblock the issue (remove the `stage:blocked` label and reassign) before the pipeline can continue.

### Single-driver enforcement

Every mutating op on an *existing* issue (i.e. all ops except `register_epic` and `register_story`) checks that `requester` matches the issue's current GitHub assignee. If they differ, the service returns `409 Conflict` with a `single_driver` detail. This prevents two agents or two humans from simultaneously driving the same story.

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
- The repo name is resolved once via `gh repo view` and cached.
