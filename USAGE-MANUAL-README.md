# USAGE MANUAL — The Automated SDLC System

A practical, end-to-end guide to running this ten-agent SDLC pipeline: how to set it up, how a feature travels from idea to merged code, what each command does, how state works, and what to do when something stalls.

> **New here?** Read **§1 (What this is)** and **§3 (First-time setup)**, then **§5 (A feature's full journey)**. Everything else is reference you can return to.

---

## Table of contents

1. [What this is](#1-what-this-is)
2. [Prerequisites](#2-prerequisites)
3. [First-time setup (once per project)](#3-first-time-setup-once-per-project)
4. [The mental model: gates, the board, and the Administrator](#4-the-mental-model-gates-the-board-and-the-administrator)
5. [A feature's full journey (the happy path)](#5-a-features-full-journey-the-happy-path)
6. [Command reference](#6-command-reference)
7. [Reading and driving state (the board)](#7-reading-and-driving-state-the-board)
8. [The Administrator service](#8-the-administrator-service)
9. [Working as a team of several people](#9-working-as-a-team-of-several-people)
10. [When things loop or block](#10-when-things-loop-or-block)
11. [Where everything lives (file & artifact map)](#11-where-everything-lives-file--artifact-map)
12. [Troubleshooting](#12-troubleshooting)
13. [Glossary](#13-glossary)

---

## 1. What this is

This repository is a **reusable SDLC pipeline** that drives a software product from a raw idea to merged, tested code through **nine specialized agents**, with a human approving every design decision.

```
✋ PRD → ✋ Epic Curator → ✋ BA → ✋ UX Planner → ✋ Tech
                                                    │
          ⚙ build(be) → ⚙ verify(be) → ⚙ build(fe) → ⚙ verify(fe)
                                                    │
                              (sensitive?) → ⚙ Security
                                                    │
                                          ✋ PR review → done
```

- **✋ = a hard human gate.** The five *design* agents (PRD, Epic, BA, UX, Tech) are **interactive** — they interview you, challenge contradictions, and present real choices. They run in your main Claude Code session.
- **⚙ = autonomous.** The *build* agents (build engine, verify engine, Security) run as background subagents. Their gate is the **pull request**.
- **The Administrator** is a small always-on service that is the **only** thing allowed to write to GitHub. Every agent hands it a "transition request"; it updates the board. This is what keeps state consistent when several people work at once.

Two ideas underpin everything:

1. **The GitHub Projects board is the single source of truth (SSOT)** for every story's stage and lane. Files never encode "what stage is this in" — the board does.
2. **Each story's artifacts live at one stable path** — `stories/us_<slug>/` — for its entire life. No moving files between folders.

---

## 2. Prerequisites

| Need | Why | Check |
|---|---|---|
| **Claude Code** | Runs the agents and slash commands | — |
| **`git`** | Branches and PRs for product code | `git --version` |
| **`gh` (GitHub CLI), authenticated** | The Administrator's only channel to GitHub | `gh auth status` |
| **A GitHub repo** | Holds product code + issues | — |
| **A GitHub Projects v2 board** | The state SSOT | create an empty one; note its number from the URL |
| **Node.js 20+** | Runs the Administrator service | `node --version` |
| **`openssl`** (optional) | Generates the Administrator token (Node fallback exists) | `openssl version` |

You also need the GitHub **owner** (org or user) that owns both the repo and the board, and the board's **project number** (the integer in `github.com/orgs/<owner>/projects/<N>`).

---

## 3. First-time setup (once per project)

### Step A — Bootstrap with `/sdlc-init`

In Claude Code, run:

```
/sdlc-init
```

It interviews you for four things — **product name**, **GitHub owner**, **repo**, **project number** — then (after a single confirmation) does the plumbing:

1. Replaces the `{{PRODUCT_NAME}}` placeholder across the repo.
2. Writes `administrator/.env` with `GH_OWNER`, `GH_REPO`, `PROJECT_NUMBER`, and a freshly generated `ADMIN_TOKEN`.
3. Creates the board **labels** and **project fields** (reading `docs/v2_board_setup.md` as the source of truth).
4. Starts the Administrator and verifies `GET /healthz` returns `{"status":"ok"}` and that an unauthenticated request is rejected with `401`.

`/sdlc-init` is **re-run safe** — it skips steps already done and treats "label already exists" as success. If `gh` isn't authenticated yet, it does steps 1–2 and tells you to run `gh auth login` (you can type `! gh auth login` right in the prompt) and re-run.

> Prefer to do it by hand? Every step is also written out in `CLAUDE.md → "Instantiating this template"`, and the exact label/field commands are in `docs/v2_board_setup.md`.

### Step B — Describe the product

`/sdlc-init` deliberately stops before any domain content. Now:

```
/sdlc-prd
```

The PRD agent interviews you about the problem, users/roles, value, scope, success metrics, capabilities, and constraints — and writes `context/prd.md`, seeding `context/project_idea.md`, a `context/business_logic.md` skeleton, and `backlog/raw/from_prd.md` (draft user stories for the Epic Curator).

Then **you** flesh out the domain (the agents read these on every run):

- `context/business_logic.md` — the deep domain doc (rules, entities, workflows, the hard concurrency edge cases).
- `context/service_mapping.md` — the service decomposition (which tables belong to which service). **This is a human architecture session — no agent invents services.**
- `context/service_documentations/<service>.md` — one per service (copy `_template.md`).

### Step C — Pick the stack

The product's tech stack starts as `TBD` in `CLAUDE.md`. **After your first story clears BA**, run `/sdlc-stack` once — an interactive, global, run-once step that chooses the stack (languages, frameworks, DB, the test + DB-setup commands) honoring the PRD's stack constraints, and writes `CLAUDE.md`'s `Stack` section. Until that section is filled in, the build and verify agents **abort by design** (they refuse to write code against an unknown stack). UX and Tech can proceed in parallel — only build needs the stack.

### Step D — (Recommended) Shakedown

Before a real wave of work, run **one throwaway story** all the way through. This is the first time the Administrator's `gh` calls hit your live board, so it surfaces any environment-specific issues (auth, board permissions, label names) on a disposable story rather than real work. See `administrator/README.md → Known limitations` for the `gh`-shaped edge cases to watch.

### Keeping the Administrator running

The Administrator must be up whenever agents are working. To (re)start it:

```bash
set -a; . administrator/.env; set +a
node administrator/server.mjs
```

It listens on `ADMIN_PORT` (default `8787`). Health check: `curl http://localhost:8787/healthz`.

---

## 4. The mental model: gates, the board, and the Administrator

Three things move together as a story progresses:

| Layer | Holds | Who writes it |
|---|---|---|
| **GitHub Projects board** | State: stage, lane, status, assignee | **Only** the Administrator |
| **The repo (`stories/us_<slug>/`)** | Artifacts: spec, ux, tech, test plan, security findings | The agent that owns each artifact |
| **git (branches + PRs)** | Product code | The build/verify engines |

**How a stage advances:** an agent finishes its work, writes its artifact, then sends the Administrator a *transition request* (e.g. "advance `us_login` from `ba` to `ux`"). The Administrator flips the `stage:` label, updates the board Status, syncs a summary onto the issue, and posts a comment linking the artifact. **No agent touches the board directly** — that single-writer rule is what prevents the drift that plagues hand-synced systems.

**Stages** (`stage:` labels): `prd → epic → ba → ux → tech → dev → test → security → done`, plus `blocked` (an escalation state).

**Lanes** (`lane:` labels): `be` (backend) and `fe` (frontend). A story has *no* lane until it reaches the build stage; the lane is set at the `dev` boundary and flips `be → fe` when the backend completes.

---

## 5. A feature's full journey (the happy path)

Here is one story, `us_org_signup`, from idea to merged. Each `✋` step is interactive and waits for your approval; each `⚙` step is autonomous.

### ✋ Stage 0 (optional) — Curate a backlog into epics

If you have a pile of raw user stories, drop them in `backlog/raw/<source>.md` and run:

```
/sdlc-epic <source>.md          # or: /sdlc-epic all
```

The Epic Curator groups them into epics (`backlog/epics/epic_<slug>.md`), dedupes, flags conflicts with `business_logic.md`, and — on your approval — asks the Administrator to register the epic and its proposed stories on the board (`stage:epic` / `stage:ba`). You can skip this and propose stories directly to the BA.

### ✋ Stage 1 — Business Analysis

```
/sdlc-ba "Organizations can self-sign-up and verify their email"
```

The BA interviews you, drives coverage of a checklist (roles, entities, state transitions, money, multi-tenancy, race conditions, out-of-scope), challenges anything that contradicts the domain doc, and writes:

- `stories/us_org_signup/spec.md` — acceptance criteria, edge cases, decisions log, **and a flat-screen list** (the raw screens this story implies).

On approval, it asks the Administrator to advance the story `ba → ux`.

### ✋ Stage 2 — UX Planning

```
/sdlc-ux us_org_signup
```

The UX Planner runs a quick **"does this fit the existing app map?"** pass (the gate that lets the story move on) and accumulates the story's flat screens into the current **batch**. When you trigger a synthesis (or a batch grows large), it re-synthesizes the *whole* accumulated set into the durable app-level map:

- `ux/app_map.md` — nav tree, screen catalog, journeys, route map, screen↔endpoint bindings.
- `stories/us_org_signup/ux.md` — this story's UX delta.

Re-synthesis is cross-story by design — that's what prevents a sprawl of disconnected screens. On approval: advance `ux → tech`.

### ✋ Stage 3 — Tech Design (the pivot)

```
/sdlc-tech us_org_signup
```

This is the **last human gate** and the **first machine-enforceable output**. The Tech architect designs backend + frontend and writes `stories/us_org_signup/tech.md` with four things:

1. A **typed interface contract** (a pluggable slot — emitted in your stack's format once the stack is picked; a language-neutral table while `Stack=TBD`).
2. **Schema changes / migrations.**
3. A **test charter** — the scenarios the verify engine must cover (not the test code).
4. A **threat model** — with a `sensitivity:` flag (auth/money/PII/tenancy/upload/admin).

It also writes `stories/us_org_signup/context_pack.md` — a pre-digested, per-service slice of the domain so downstream agents don't re-read the whole `business_logic.md`.

On approval: advance `tech → dev`, and if sensitive, flag the story `security-required`. **Everything after this point is autonomous, because the contract is now locked.**

### ⚙ Stage 4 — Build & Verify (backend first, then frontend)

The build runs **serially, backend before frontend**, because the frontend binds to the *merged backend code* as its real contract.

```
/sdlc-build  us_org_signup be      # backend: code + tests + migrations, opens a PR
/sdlc-verify us_org_signup be      # backend: coverage matrix from the test charter, runs suite, merges on green
/sdlc-build  us_org_signup fe      # frontend: only after the backend PR is merged
/sdlc-verify us_org_signup fe      # frontend
```

- The **build engine** writes code with TDD (tests named per acceptance criterion), respects mechanical gates for its layer (backend: audit logs, tenant scoping, no cross-schema joins; frontend: a11y, i18n, design-token swappability), opens a PR, and asks the Administrator to advance `dev → test`.
- The **verify engine** builds a coverage matrix from the test charter, fills gaps, runs the full suite, and **on green merges the PR**. It never edits product code — if it finds a bug it loops the story back to `dev` (see §10).
- On a green **backend** verify, the story hands off to the frontend lane (lane flips `be → fe`, stage returns to `dev`). On a green **frontend** verify, the story heads to security (if sensitive) or `done`.

### ⚙ Stage 5 — Security (only if flagged sensitive)

```
/sdlc-security us_org_signup
```

Runs **only** when the Tech threat model flagged the story sensitive. It performs authorized testing of *your own app* against the named pain points (auth, money, PII, tenancy, upload, admin). **Confirmed** findings block the merge and loop the story back to `dev`; a clean pass gate-checks CI, merges the held frontend PR, and advances `security → done`. It never fixes code and never touches a non-sensitive story.

### ✋ Stage 6 — Done

The story is merged and at `stage:done`. When every story under an epic is `done` (or marked `dropped`), the Administrator closes the epic.

### Check progress at any time

```
/sdlc-status
```

Reads the board and prints a stage × lane dashboard. It's **read-only** — it never changes state.

---

## 6. Command reference

| Command | Stage | Mode | Produces |
|---|---|---|---|
| `/sdlc-init` | Setup (once) | ✋ Interactive | Wires the template to your product + board; starts the Administrator |
| `/sdlc-prd` | Inception (once) | ✋ Interactive | `context/prd.md`; seeds `project_idea.md` + `business_logic.md` skeleton |
| `/sdlc-epic <file\|all>` | Backlog → epics | ✋ Interactive | `backlog/epics/epic_<slug>.md`; registers epics + stories on the board |
| `/sdlc-ba "<feature>"` | Business analysis | ✋ Interactive | `stories/us_<slug>/spec.md` + flat-screen list |
| `/sdlc-stack` | Stack (once, after first BA) | ✋ Interactive | `CLAUDE.md` `Stack` section — languages, frameworks, DB, test + DB-setup commands |
| `/sdlc-ux <story>` | UX planning | ✋ Interactive | `ux/app_map.md` (durable) + `stories/us_<slug>/ux.md` |
| `/sdlc-tech <story>` | Tech design | ✋ Interactive | `stories/us_<slug>/tech.md`: contract, schema, test charter, threat model |
| `/sdlc-build <story> <layer>` | Implementation | ⚙ Autonomous | Code/tests/migrations on a branch + PR (`layer ∈ {be, fe}`) |
| `/sdlc-verify <story> <layer>` | Verification | ⚙ Autonomous | Coverage matrix + run results; merges the PR on green |
| `/sdlc-security <story>` | Security (risk-triggered) | ⚙ Autonomous | `stories/us_<slug>/security.md`; blocks merge on confirmed findings |
| `/sdlc-status` | — | Read-only | Board dashboard (counts per stage × lane) |

**Order for a single story:** `ba → ux → tech → build be → verify be → build fe → verify fe → (security) → done`. The design stages need approval before the next runs; the build stages run when you invoke them in that order.

---

## 7. Reading and driving state (the board)

State lives on the GitHub Projects board, mirrored as labels on each issue.

**Two label axes:**
- `stage:` — exactly one per story: `prd, epic, ba, ux, tech, dev, test, security, blocked, done`.
- `lane:` — `be` or `fe`, present only once a story reaches the build stages.

Plus `type:epic` / `type:user-story`, a `service:<name>` label, and two markers: `security-required` (set by Tech's threat model) and `dropped` (manual — excludes a story from the epic-close check).

**To see state:** run `/sdlc-status`, or query the board directly with read-only `gh` (e.g. `gh issue list --label "stage:dev" --json number,title,labels`). `/sdlc-status` is the only sanctioned *reader* outside the Administrator; everything that *writes* state goes through the Administrator.

**You change state by running the next stage's command** — never by hand-editing labels. Hand-edits desync the board from the artifacts and break the single-writer guarantee.

> The full label set, colors, and the project-field setup commands are in `docs/v2_board_setup.md`.

---

## 8. The Administrator service

The Administrator (`administrator/server.mjs`, Node 20, no dependencies) is a thin always-on HTTP service. It is the **only** writer to GitHub.

- **Endpoints:** `GET /healthz` (liveness) and `POST /transition` (every state change). All `POST`s require `Authorization: Bearer <ADMIN_TOKEN>`.
- **Config** (`administrator/.env`): `ADMIN_PORT` (default 8787), `GH_OWNER`, `GH_REPO`, `PROJECT_NUMBER`, `ADMIN_TOKEN`, `MAX_ROUNDS` (default 3).
- **Seven operations:** `register_epic`, `register_story`, `advance`, `set_lane`, `flag_security`, `gate_merge`, `epic_close_check`.

**Guarantees it enforces:**

- **Single writer.** Concurrent transitions are serialized by GitHub, so five people on five stories never corrupt the board.
- **Single driver.** A mutating op is rejected (`409`) if the requester isn't the story's current assignee — two people can't drive the same story.
- **Read-before-write idempotency.** If a story is already at the target stage, the op is a no-op, so retries are safe.
- **Loop guard.** Repeated `→dev` feedback loops are counted; after `MAX_ROUNDS` the story is escalated to `stage:blocked` instead of looping forever (see §10).
- **Never auto-creates labels.** A missing label is a loud `502` — run the setup from `docs/v2_board_setup.md` (or `/sdlc-init`) first.

See `administrator/README.md` for the full operation table, the request envelope, and documented `gh`-shape limitations.

> **Never commit `administrator/.env`** — it holds your token. It's gitignored.

---

## 9. Working as a team of several people

The system is built for several developers working concurrently:

- **One story per developer.** Each story has a single **assignee** (its "driver"). The Administrator's single-driver check rejects anyone else trying to move that story.
- **No file contention.** Five people on five stories touch five different `stories/us_<slug>/` folders — and the board (not files) holds state, serialized by GitHub.
- **Interactive stages run in *your* main session.** Because design agents use interactive pickers (which only render in your session), each developer drives their own stories from their own Claude Code session.
- **One Administrator, shared.** Everyone's agents point at the same Administrator service (it holds the shared `gh` auth and board access). Stand it up once where the team can reach it.

---

## 10. When things loop or block

Defects are **state transitions on the board**, not "remember to re-run a command."

- **verify → dev.** A code bug, seam violation, or guideline violation found by the verify engine loops the story back to `stage:dev` (same lane), with the failure commented on the PR. Re-run `/sdlc-build <story> <layer>` to fix, then `/sdlc-verify` again.
- **security → dev.** A confirmed security finding blocks the merge and loops to `dev`. Fix and re-verify.
- **design → upstream.** If a build/verify agent hits a story↔design contradiction or an impossible design, it routes the story back to `tech` (or `ba`) with the question recorded — no guessing.

**The loop guard.** Each `→dev` loop increments a counter. After `MAX_ROUNDS` (default 3) the Administrator stops looping and moves the story to **`stage:blocked`**, posting why. A blocked story needs a **human**: read the comments, fix the underlying design or spec, then manually clear `stage:blocked` (remove the label / reassign) to resume. The counter resets when a story changes lanes (`be → fe`), so each lane gets its own retry budget.

**Watch `/sdlc-status` for `stage:blocked`** — those are the stories that need your attention.

---

## 11. Where everything lives (file & artifact map)

```
context/
  prd.md                       PRD agent (inception)
  project_idea.md              vision (PRD-seeded, human-owned)
  business_logic.md            the deep domain doc (every agent reads it)
  service_mapping.md           service decomposition (human architecture session)
  service_documentations/<svc>.md   per-service detail (append-only by agents)
ux/
  app_map.md                   durable app-level UX map (UX Planner)
  batches/                     UX batch accumulation
backlog/
  raw/                         drop raw user-story dumps here
  epics/                       epic files (Epic Curator)
stories/
  us_<slug>/                   ALL of one story's artifacts, one stable path:
    spec.md         (BA)         ux.md          (UX delta)
    tech.md         (Tech)       test_plan.md   (Verify)
    security.md     (Security)   context_pack.md (per-service domain slice)
  _template/                   skeletons for the above
administrator/
  server.mjs                   the single GitHub writer (run this)
  .env / .env.example          config (token, owner, project — .env is gitignored)
  transition_request.schema.json   the request envelope agents emit
  README.md                    the Administrator contract + limitations
.claude/
  agents/                      the 10 agent definitions (kebab-case files)
  commands/                    the slash commands
docs/
  v2_board_setup.md            labels + project fields (the setup source of truth)
  v2_ci_gates.md               the CI checks gate_merge requires
  v2_sdlc_plan.md              the V2 design + decisions log (§15)
  v2_implementation_plan.md    how V2 was built
CLAUDE.md                      conventions every agent loads
```

Product code (once the stack is picked) lands in `services/<svc>/`, `apps/web/modules/<svc>/`, `supabase/migrations/`, and `tests/`.

---

## 12. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| An agent says a label is missing | Board setup not run (or a typo'd label) | Run `/sdlc-init`, or the label commands in `docs/v2_board_setup.md`. Agents never auto-create labels. |
| Transition request fails with `401` | Administrator token missing/wrong | Ensure the agent's environment has `ADMIN_TOKEN` matching `administrator/.env`. |
| Transition fails with `409` | You're not the story's assignee (single-driver) | Reassign the story to yourself, or let its driver run it. |
| Build/verify agent aborts immediately | `Stack` section in `CLAUDE.md` is still `TBD` | Run `/sdlc-stack` first (§3 Step C). |
| `/healthz` doesn't respond | Administrator not running, or port in use | Restart it (`node administrator/server.mjs` with env sourced); check `ADMIN_PORT`. |
| Story stuck at `stage:blocked` | Loop guard escalated after `MAX_ROUNDS` | Read the issue comments, fix the root cause, clear the `stage:blocked` label to resume (§10). |
| Frontend build refuses to run | Backend lane not merged yet | Run `/sdlc-build … be` and `/sdlc-verify … be` to green first. |
| `gh` errors on board ops | Not authenticated, or wrong owner/project | `gh auth status`; verify `GH_OWNER`/`GH_REPO`/`PROJECT_NUMBER` in `.env`. |

---

## 13. Glossary

- **Agent** — one specialized subagent that owns a stage (e.g. the BA, the build engine).
- **Stage** — where a story is in the pipeline; a `stage:` label on its issue.
- **Lane** — `be` or `fe`; which layer the build/verify is working on.
- **Story** — one unit of work, `us_<slug>`, with all artifacts under `stories/us_<slug>/`.
- **Epic** — a group of related stories; an organizing structure, not a pipeline stage.
- **Transition request** — the JSON an agent sends the Administrator to change board state.
- **The Administrator** — the only service that writes to GitHub.
- **Board (SSOT)** — the GitHub Projects board; the single source of truth for state.
- **Test charter** — the scenarios (from Tech) the verify engine must cover; not test code.
- **Context pack** — a pre-digested, per-service slice of the domain for one story.
- **Loop guard** — the mechanism that escalates an over-looping story to `stage:blocked`.

---

*For the design rationale behind these choices, see `docs/v2_sdlc_plan.md`. For conventions every agent follows, see `CLAUDE.md`.*
