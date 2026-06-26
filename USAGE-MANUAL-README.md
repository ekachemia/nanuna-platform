# USAGE MANUAL — The Automated SDLC System

A practical, end-to-end guide to running this twelve-agent SDLC pipeline: how to set it up, how a feature travels from idea to merged code, what each command does, how state works, and what to do when something stalls.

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

This repository is a **reusable SDLC pipeline** that drives a software product from a raw idea to merged, tested code through **twelve specialized agents**, with a human approving every design decision and an **independent critic** reviewing the contract before code is written.

```
✋ PRD → ✋ Epic Curator → ✋ BA → ✋ Stack → ✋ UX Planner → ✋ Scorer → ✋ Tech → 🔍 Design Critic
                                                                  │
                  ⚙ build(be) → ⚙ verify(be) → ⚙ build(fe) → ⚙ verify(fe)
                                                                  │
                              (sensitive?) → ⚙ Security
                                                                  │
                                          ✋ PR review → done

Out of pipeline (on demand):  🔎 /sdlc-research   ·   📊 /sdlc-optimize   ·   📋 /sdlc-status
```

- **✋ = a hard human gate.** The *design* agents (PRD, Epic, BA, Stack, UX, Scorer, Tech) are **interactive** — they interview you, challenge contradictions, and present real choices. They run in your main Claude Code session.
- **🔍 = the independent design-review gate.** A separate critic (`/sdlc-tech-review`) that did **not** write the design reviews the locked contract with fresh eyes and owns the `tech→dev` advance.
- **⚙ = autonomous.** The *build* agents (build engine, verify engine, Security) run as background subagents. Their gate is the **pull request**. Verify also reviews the diff and enforces a hard acceptance-coverage gate.
- **The Administrator** is a small always-on service that is the **only** thing allowed to write to GitHub. Every agent hands it a "transition request"; it updates the board and maintains a pinned `📋 Project Context` issue. This is what keeps state consistent when several people work at once.
- **Out-of-pipeline helpers:** `/sdlc-research` (deep research on a third-party integration) and `/sdlc-optimize` (advisory token + capacity report — changes nothing). Neither is a board stage.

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

It first asks the **project type**, then does the plumbing:

- **Existing platform** (you're improving a product that already has a repo + board): it interviews you for **product name**, **GitHub owner**, **repo**, **project number**, then (after one confirmation) replaces `{{PRODUCT_NAME}}`, writes `administrator/.env`, creates the board **labels** + **project fields** (from `docs/v2_board_setup.md`), and starts the Administrator with a `/healthz` + `401` check.
- **New product**: the repo + board are created **after the PRD** so the product gets its own repo with everything inside it. The first `/sdlc-init` run only sets the name, writes `.env`, and starts the Administrator; you then run `/sdlc-prd` and **re-run `/sdlc-init`**, which calls the Administrator's `create_project` op to create the repo, board, and labels and move the artifacts into the new repo.

`/sdlc-init` is **re-run safe** — it skips steps already done and treats "label already exists" as success. If `gh` isn't authenticated yet, it does the local steps and tells you to run `gh auth login` (you can type `! gh auth login` right in the prompt) and re-run.

> Prefer to do it by hand? Every step is also written out in `CLAUDE.md → "Instantiating this template"`, and the exact label/field commands are in `docs/v2_board_setup.md`.

### Step B — Describe the product

`/sdlc-init` deliberately stops before any domain content. Now:

```
/sdlc-prd
```

The PRD agent interviews you about the problem, users/roles, value, scope, success metrics, capabilities, and constraints — and writes `context/prd.md`, seeding `context/project_idea.md` and a `context/business_logic.md` skeleton. It does **not** draft user stories: the Epic Curator now works **top-down** — it reads the PRD, forms epics, and generates the stories under each epic (`/sdlc-epic`). (For a new product, this is the point where you re-run `/sdlc-init` to create the project repo.)

Then **you** flesh out the domain (the agents read these on every run):

- `context/business_logic.md` — the deep domain doc (rules, entities, workflows, the hard concurrency edge cases).
- `context/service_mapping.md` — the service decomposition (which tables belong to which service). **This is a human architecture session — no agent invents services.**
- `context/service_documentations/<service>.md` — one per service (copy `_template.md`).

### Step C — Pick the stack

The product's tech stack starts as `TBD` in `CLAUDE.md`. `/sdlc-stack` is the **gate between BA and UX**: after your first story clears BA, run it once — an interactive, run-once step that chooses the stack (languages, frameworks, DB, the test + DB-setup commands) honoring the PRD's stack constraints, writes `CLAUDE.md`'s `Stack` section, and records the decision on the board's context issue. Until that section is filled in, the build and verify agents **abort by design** (they refuse to write code against an unknown stack).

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

**Stages** (`stage:` labels): `prd → epic → ba → stack → ux → tech → dev → test → security → done`, plus `blocked` (an escalation state). `stack` is the one-time global gate; the independent design review sits within the `tech → dev` transition.

**Lanes** (`lane:` labels): `be` (backend) and `fe` (frontend). A story has *no* lane until it reaches the build stage; the lane is set at the `dev` boundary and flips `be → fe` when the backend completes.

---

## 5. A feature's full journey (the happy path)

Here is one story, `us_org_signup`, from idea to merged. Each `✋` step is interactive and waits for your approval; each `⚙` step is autonomous.

### ✋ Stage 0 — Curate the PRD into epics + stories (top-down)

```
/sdlc-epic                      # default: derive from the PRD
```

The Epic Curator works **top-down**: it reads `context/prd.md`, **forms epics first**, then **generates the user stories under each epic** (`backlog/epics/epic_<slug>.md`, plus a re-runnable record at `backlog/raw/from_prd.md`), dedupes, flags conflicts with `business_logic.md`, and — on your approval — asks the Administrator to register the epics and stories on the board (`stage:epic` / `stage:ba`). (Have your own raw story file instead? `/sdlc-epic <source>.md` parses it bottom-up.)

### ✋ Stage 1 — Business Analysis

```
/sdlc-ba "Organizations can self-sign-up and verify their email"
```

The BA interviews you, drives coverage of a checklist (roles, entities, state transitions, money, multi-tenancy, race conditions, out-of-scope), challenges anything that contradicts the domain doc, and writes:

- `stories/us_org_signup/spec.md` — acceptance criteria, edge cases, decisions log, **and a flat-screen list** (the raw screens this story implies).

On approval, it asks the Administrator to advance the story `ba → ux`.

### ✋ Stack gate — pick the stack once (after the first BA, before UX)

```
/sdlc-stack
```

The first time a story clears BA, choose the product stack. This writes `CLAUDE.md`'s `Stack` section and records the decision on the board's context issue. It's a one-time global gate — later stories skip it. Until it's done, build/verify abort by design.

### ✋ Stage 2 — UX Planning

```
/sdlc-ux us_org_signup
```

The UX Planner runs a quick **"does this fit the existing app map?"** pass (the gate that lets the story move on) and accumulates the story's flat screens into the current **batch**. When you trigger a synthesis (or a batch grows large), it re-synthesizes the *whole* accumulated set into the durable app-level map:

- `ux/app_map.md` — nav tree, screen catalog, journeys, route map, screen↔endpoint bindings.
- `stories/us_org_signup/ux.md` — this story's UX delta.

Re-synthesis is cross-story by design — that's what prevents a sprawl of disconnected screens. On approval: advance `ux → tech`.

### ✋ Scorer — the MVP roadmap (batch, after UX)

```
/sdlc-score
```

Run once after UX has shaped the screens. The Scorer ranks the **epics** by value vs effort/risk/dependencies and writes `docs/mvp_roadmap.md`, ordering epics into **MVP / Wave 2 / Wave 3** and tagging each with an `mvp:<wave>` label. This tells you whose stories to take through Tech and build first. It's a batch pass over epics, not a per-story step.

### ✋ Stage 3 — Tech Design (the pivot)

```
/sdlc-tech us_org_signup
```

This is the **last human gate** and the **first machine-enforceable output**. The Tech architect designs backend + frontend and writes `stories/us_org_signup/tech.md` with four things:

1. A **typed interface contract** (a pluggable slot — emitted in your stack's format once the stack is picked; a language-neutral table while `Stack=TBD`).
2. **Schema changes / migrations.**
3. A **test charter** — the scenarios the verify engine must cover (not the test code).
4. A **threat model** — with a `sensitivity:` flag (auth/money/PII/tenancy/upload/admin).

It also writes `stories/us_org_signup/context_pack.md` — a pre-digested, per-service slice of the domain that build, verify, and security read instead of re-reading the whole `business_logic.md`.

The Tech agent runs an author self-review but **does not advance the board itself** — it hands off to the independent critic below.

### 🔍 Stage 3b — Independent design review (the gate that makes autonomy safe)

```
/sdlc-tech-review us_org_signup
```

A separate critic that did **not** write the design reviews `tech.md` against `spec.md` with fresh context — checking AC/EDGE coverage, contract completeness, concurrency vs the golden races, threat-model correctness (it catches an *under-set* `sensitivity` flag), schema safety, multi-tenancy, and idempotency. It writes `stories/us_org_signup/tech_review.md`.

- **Block:** blocking findings are reported; re-run `/sdlc-tech` to fix, then review again. No advance.
- **Pass:** the critic emits `advance(tech → dev)` and `flag_security` — the advance the architect deliberately doesn't own. **Everything after this point is autonomous, because the contract is now locked *and independently reviewed*.**

### ⚙ Stage 4 — Build & Verify (backend first, then frontend)

The build runs **serially, backend before frontend**, because the frontend binds to the *merged backend code* as its real contract.

```
/sdlc-build  us_org_signup be      # backend: code + tests + migrations, opens a PR
/sdlc-verify us_org_signup be      # backend: coverage matrix from the test charter, runs suite, merges on green
/sdlc-build  us_org_signup fe      # frontend: only after the backend PR is merged
/sdlc-verify us_org_signup fe      # frontend
```

- The **build engine** writes code with TDD (tests named per acceptance criterion), respects mechanical gates for its layer (backend: audit logs, tenant scoping, no cross-schema joins; frontend: a11y, i18n, design-token swappability), opens a PR, and asks the Administrator to advance `dev → test`.
- The **verify engine** builds a coverage matrix from the test charter, fills gaps, runs the full suite, **reviews the diff** (contract conformance, correctness, security smells), and enforces a **hard acceptance-coverage gate** (every spec `AC-N` must map to a passing test — ACs may never be deferred). It merges the PR only when the suite is green, every AC is covered, and there are no blocking review findings. It never edits product code — any of those failing loops the story back to `dev` (see §10).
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
| `/sdlc-prd` | Inception (once) | ✋ Interactive | `context/prd.md`; seeds `project_idea.md` + `business_logic.md` skeleton (no stories) |
| `/sdlc-epic` (or `<file\|all>`) | PRD → epics + stories | ✋ Interactive | Epics **and their stories**, top-down from the PRD (or bottom-up from a raw file); registers them on the board |
| `/sdlc-ba "<feature>"` | Business analysis | ✋ Interactive | `stories/us_<slug>/spec.md` + flat-screen list |
| `/sdlc-stack` | Stack — gate between BA and UX | ✋ Interactive | `CLAUDE.md` `Stack` section — languages, frameworks, DB, test + DB-setup commands |
| `/sdlc-ux <story>` | UX planning | ✋ Interactive | `ux/app_map.md` (durable) + `stories/us_<slug>/ux.md` |
| `/sdlc-score` | MVP roadmap (batch, after UX) | ✋ Interactive | `docs/mvp_roadmap.md`; tags epics `mvp:<wave>` |
| `/sdlc-tech <story>` | Tech design | ✋ Interactive | `stories/us_<slug>/tech.md` + `context_pack.md`; hands to review (does not advance) |
| `/sdlc-tech-review <story>` | Independent design review (gate) | 🔍 Independent | `stories/us_<slug>/tech_review.md`; on pass owns the `tech→dev` advance + `flag_security` |
| `/sdlc-build <story> <layer>` | Implementation | ⚙ Autonomous | Code/tests/migrations on a branch + PR (`layer ∈ {be, fe}`) |
| `/sdlc-verify <story> <layer>` | Verification | ⚙ Autonomous | Coverage matrix + diff review + hard AC-coverage gate + run results; merges on green |
| `/sdlc-security <story>` | Security (risk-triggered) | ⚙ Autonomous | `stories/us_<slug>/security.md`; blocks merge on confirmed findings |
| `/sdlc-status` | — | Read-only | Board dashboard (counts per stage × lane) |
| `/sdlc-research <service>` | Out of pipeline | 🔎 Standalone | `context/service_documentations/integrations/<service>.md`: integration dossier (no board, no `gh`) |
| `/sdlc-optimize <pre-dev\|post-dev>` | Out of pipeline | 📊 Advisory | `docs/optimization/<checkpoint>.md`: token + capacity advice — changes nothing |

**Order for a single story:** `ba → (stack, once) → ux → tech → tech-review → build be → verify be → build fe → verify fe → (security) → done`. `/sdlc-score` runs once as a batch after UX. The design stages need approval before the next runs; the build stages run when you invoke them in that order.

---

## 7. Reading and driving state (the board)

State lives on the GitHub Projects board, mirrored as labels on each issue.

**Label axes:**
- `stage:` — exactly one per story: `prd, epic, ba, stack, ux, tech, dev, test, security, blocked, done`.
- `lane:` — `be` or `fe`, present only once a story reaches the build stages.
- `mvp:` — `mvp` / `wave-2` / `wave-3`, set by the Scorer on **epics**.

Plus `type:epic` / `type:user-story` / `type:context` (the pinned project-context issue), a `service:<name>` label, and two markers: `security-required` (set by Tech's threat model, applied by the critic) and `dropped` (manual — excludes a story from the epic-close check).

**To see state:** run `/sdlc-status`, or query the board directly with read-only `gh` (e.g. `gh issue list --label "stage:dev" --json number,title,labels`). `/sdlc-status` is the only sanctioned *reader* outside the Administrator; everything that *writes* state goes through the Administrator.

**You change state by running the next stage's command** — never by hand-editing labels. Hand-edits desync the board from the artifacts and break the single-writer guarantee.

> The full label set, colors, and the project-field setup commands are in `docs/v2_board_setup.md`.

---

## 8. The Administrator service

The Administrator (`administrator/server.mjs`, Node 20, no dependencies) is a thin always-on HTTP service. It is the **only** writer to GitHub.

- **Endpoints:** `GET /healthz` (liveness) and `POST /transition` (every state change). All `POST`s require `Authorization: Bearer <ADMIN_TOKEN>`.
- **Config** (`administrator/.env`): `ADMIN_PORT` (default 8787), `GH_OWNER`, `GH_REPO`, `PROJECT_NUMBER`, `ADMIN_TOKEN`, `MAX_ROUNDS` (default 3).
- **Eleven operations:** `register_epic`, `register_story`, `advance`, `set_lane`, `flag_security`, `gate_merge`, `epic_close_check`, `register_context` / `update_context` (the pinned `📋 Project Context` issue), `set_mvp_wave` (Scorer tags epics), and `create_project` (new-product repo + board bootstrap).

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
  business_logic.md            the deep domain doc (agents read the per-story context_pack when present)
  service_mapping.md           service decomposition (human architecture session)
  service_documentations/<svc>.md         per-service detail (append-only by agents)
  service_documentations/integrations/<svc>.md   integration dossiers (/sdlc-research)
ux/
  app_map.md                   durable app-level UX map (UX Planner)
  batches/                     UX batch accumulation
backlog/
  raw/                         human raw-story dumps; from_prd.md is the Curator's generated record
  epics/                       epic files + their generated stories (Epic Curator)
stories/
  us_<slug>/                   ALL of one story's artifacts, one stable path:
    spec.md         (BA)         ux.md          (UX delta)
    tech.md         (Tech)       tech_review.md (Design Critic verdict)
    context_pack.md (per-story domain slice)   test_plan.md   (Verify: coverage + review + runs)
    security.md     (Security)
  _template/                   skeletons for the above
administrator/
  server.mjs                   the single GitHub writer (run this)
  .env / .env.example          config (token, owner, project — .env is gitignored)
  transition_request.schema.json   the request envelope agents emit
  README.md                    the Administrator contract + limitations
  test.sh                      no-GitHub smoke test of the HTTP contract
.claude/
  agents/                      the 14 agent definitions (kebab-case files, incl. init)
  commands/                    the 15 slash commands
docs/
  v2_board_setup.md            labels + project fields (the setup source of truth)
  mvp_roadmap.md               epic-level MVP roadmap (Scorer)
  optimization/<checkpoint>.md advisory token + capacity reports (Optimizer)
  v2_ci_gates.md               the CI checks gate_merge requires
  v2_sdlc_plan.md              the V2 design + decisions log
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
- **Context pack** — a pre-digested, per-service slice of the domain for one story; build/verify/security read it instead of the full `business_logic.md`.
- **Design Critic** — the independent agent (`/sdlc-tech-review`) that reviews the locked contract with fresh context and owns the `tech→dev` advance.
- **Acceptance-coverage gate** — Verify's hard rule: every spec `AC-N` must map to a passing test before merge.
- **MVP roadmap** — the Scorer's epic-level ordering into release waves (`docs/mvp_roadmap.md`).
- **Context issue** — the pinned `📋 Project Context` GitHub issue the Administrator keeps in sync.
- **Loop guard** — the mechanism that escalates an over-looping story to `stage:blocked`.

---

*For the design rationale behind these choices, see `docs/v2_sdlc_plan.md`. For conventions every agent follows, see `CLAUDE.md`.*
