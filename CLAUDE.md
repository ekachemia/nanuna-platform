# {{PRODUCT_NAME}} — Automated SDLC (V2)

This repository implements a **ten-agent SDLC pipeline** for your product:

```
✋ PRD → ✋ Epic Curator → ✋ BA → ✋ Stack → ✋ UX Planner → ✋ Tech
                                                       │
         ⚙ dev(be) → ⚙ verify(be) → ⚙ dev(fe) → ⚙ verify(fe)
                                                       │
                              (sensitive?) → ⚙ Security
                                                       │
                                          ✋ PR review → done
```

A ✋ marks a **hard human approval gate**; a ⚙ marks an **autonomous** (subagent) stage.  
The **Administrator** is the single GitHub writer invoked at every transition.

Design stages (PRD → Tech) are interactive and run in a human's main session. Build stages (dev, verify, security) are autonomous subagents. The Administrator absorbs all GitHub bookkeeping so interactive agents stay pure.

The product itself does not live in this repo yet — the SDLC scaffolding ships first. Real product code will land in `services/<svc>/`, `apps/web/modules/<svc>/`, and `supabase/migrations/` once the stack is picked.

---

## Instantiating this template

This repo ships empty. To point it at a real product:

**The fast path — `/sdlc-init`.** Run `/sdlc-init` once. It interviews you for the product name, GitHub owner, repo, and project-board number, then does steps 1–4 below for you: replaces `{{PRODUCT_NAME}}`, writes `administrator/.env` (with a generated `ADMIN_TOKEN`), creates the board labels + project fields from `docs/v2_board_setup.md`, and starts the Administrator with a health check. It does **not** do steps 5–6 (domain + stack) — those stay with you and `/sdlc-prd`. Re-run-safe; degrades gracefully if `gh` isn't authed yet.

What `/sdlc-init` automates (and you can still do by hand):

1. **Set the product name.** Replace `{{PRODUCT_NAME}}` everywhere with your product's name. On macOS:
   `grep -rl '{{PRODUCT_NAME}}' . | xargs sed -i '' 's/{{PRODUCT_NAME}}/YourProduct/g'`
2. **Configure GitHub.** Set `GH_OWNER` and `PROJECT_NUMBER` in `administrator/.env` (copy `.env.example`). These are required — the Administrator will fail loudly without them.
3. **Run board setup.** Follow `docs/v2_board_setup.md` to create all `stage:`, `lane:`, `type:`, and marker labels and the Status/Stage/Lane project fields. **Do this before any agent runs.** Agents fail loudly if a label is missing; they never auto-create labels.
4. **Stand up the Administrator.** Start the service (`node administrator/server.mjs`) and confirm `GET /healthz` returns `{"status":"ok"}`. The Administrator is the only process that calls `gh`; every other agent POSTs transition requests to it.

Then, by hand (`/sdlc-init` deliberately stops here):

5. **Fill in the domain.** Populate `context/project_idea.md`, `context/business_logic.md`, and `context/service_mapping.md`, then add one file per service under `context/service_documentations/` (copy `_template.md`). `/sdlc-prd` jump-starts this.
6. **Pick the stack.** After your first story clears BA, run `/sdlc-stack` once to choose and record the product stack; until the Stack section below is filled, the build/verify agents abort by design.

Steps 3–4 (board + Administrator) are the foundation; all other steps depend on them.

---

## Agent roster

| # | Agent | File | Mode | Command | Purpose |
|---|---|---|---|---|---|
| 0 | **PRD** | `prd.md` | ✋ Interactive | `/sdlc-prd` | Turns a business idea into a PRD; seeds `context/` once per project; auto-drafts `backlog/raw/from_prd.md` |
| 1 | **Epic Curator** | `epic-curator.md` | ✋ Interactive | `/sdlc-epic` | Groups raw/PRD-derived stories into epics; registers them via Administrator |
| 2 | **Business Analyst** | `business-analyst.md` | ✋ Interactive | `/sdlc-ba` | Deepens a single story into spec + flat screen list; emits `stories/us_<slug>/spec.md` |
| 3 | **Stack Picker** | `stack-picker.md` | ✋ Interactive (run once) | `/sdlc-stack` | Chooses the product stack after the first story clears BA; writes this file's **Stack** section |
| 4 | **UX Planner** | `ux-planner.md` | ✋ Interactive | `/sdlc-ux` | Synthesizes accumulated flat screens into the app-level UX map + per-story `ux.md` |
| 5 | **Tech Architect** | `tech-architect.md` | ✋ Interactive | `/sdlc-tech` | Designs backend + frontend; emits typed contract, schema, test charter, threat model |
| 6 | **Build engine** | `build-engine.md` | ⚙ Autonomous | `/sdlc-build <story> <layer>` | Implements code/tests/migrations for `layer ∈ {be, fe}`; opens a PR |
| 7 | **Verify engine** | `verify-engine.md` | ⚙ Autonomous | `/sdlc-verify <story> <layer>` | Builds coverage matrix from test charter; runs suite; merges on green |
| 8 | **Security** | `security.md` | ⚙ Autonomous (risk-triggered) | `/sdlc-security <story>` | Authorized testing of the threat-model pain points; confirmed findings block merge |
| 9 | **Administrator** | _(service)_ | Deterministic | _(invoked via HTTP POST)_ | The only `gh` caller; executes all board mutations at every stage transition |

The **Tech gate is the pivot**: it is the last human gate and the first to emit machine-enforceable outputs (typed contract, threat-model flag, test charter). Everything after it is autonomous because the contract is locked there.

---

## How to use

**Stage 0 — PRD (once per project).**
```
/sdlc-prd
```
Interview-driven. Produces `context/prd.md`; seeds `context/project_idea.md` and a `context/business_logic.md` skeleton.

**Stage 1 — Epic curation.** Drop raw stories at `backlog/raw/<source>.md`, then:
```
/sdlc-epic <source>.md         # or: /sdlc-epic all
```
Produces `backlog/epics/epic_<slug>.md`. The Administrator registers each epic and its proposed story sub-issues on the board (`stage:epic` / `stage:ba`).

**Stage 2 — Business Analysis.** Take a story from an epic (or propose one directly):
```
/sdlc-ba "<feature idea in plain English>"
```
Produces `stories/us_<slug>/spec.md`. The Administrator advances the story to `stage:ux`.

**Stack — pick once, after your first story clears BA.**
```
/sdlc-stack
```
Interview-driven; runs **once per project**. Chooses the product stack (languages, frameworks, DB, the test + DB-setup commands) honoring the PRD's stack constraints, and writes the **Stack** section of this file. Until it runs, the build/verify/security agents abort by design. UX and Tech can proceed in parallel — only build needs the stack.

**Stage 3 — UX Planning.**
```
/sdlc-ux us_<slug>             # or: /sdlc-ux --batch  (re-synthesis pass over all accumulated screens)
```
Produces/updates `ux/app_map.md` (durable, append-only app-level map) and `stories/us_<slug>/ux.md`. The Administrator advances to `stage:tech`.

**Stage 4 — Tech Design.**
```
/sdlc-tech us_<slug>
```
Reads `stories/us_<slug>/spec.md` and `stories/us_<slug>/ux.md`. Produces `stories/us_<slug>/tech.md` (typed contract + schema + test charter + threat model). Also auto-appends to `context/service_documentations/<service>.md` for any new public APIs / events / cross-service deps. The Administrator advances to `stage:dev` and sets `security-required` if the story is sensitive.

**Stage 5 — Build (backend, then frontend).**
```
/sdlc-build us_<slug> be
/sdlc-build us_<slug> fe       # runs only after verify(be) has merged the backend branch
```
Backend writes to `services/<svc>/`, `supabase/migrations/`, `tests/<svc>/` on branch `feat/<id>`.  
Frontend writes to `apps/web/modules/<svc>/`, `tests/web/<svc>/` on branch `feat/fe_<id>` (off `main`; binds to the merged backend code as contract).

**Stage 6 — Verify (backend, then frontend).**
```
/sdlc-verify us_<slug> be
/sdlc-verify us_<slug> fe
```
Builds a coverage matrix from the test charter; fills gaps; runs suite. On green: merges the PR and the Administrator advances stage. On failure: the Administrator loops `stage:test → stage:dev` on the same lane; if loop rounds exceed `MAX_ROUNDS` the story is escalated to `stage:blocked`.

**Stage 7 — Security (risk-triggered only).**
```
/sdlc-security us_<slug>
```
Runs only when `security-required` is set. Confirmed findings block merge and loop `stage:security → stage:dev`. Re-runs after the dev fix.

**Anytime:**
```
/sdlc-status
```
Pipeline dashboard — reads the board and reports counts per stage.

---

## Board = SSOT; story artifacts at stable shard paths

**The GitHub Projects board is the single source of truth (SSOT) for every story's stage, lane, assignee, and status.** File location is no longer state. There is no `work_in_progress/ → output/` state machine (that V1 model is deleted in V2).

Each story's artifacts live at one stable shard path for its entire lifecycle:

```
stories/us_<slug>/
  spec.md          — Business Analyst: story spec, ACs, flat screen list
  ux.md            — UX Planner: per-story UX delta (screen flows, component decisions)
  tech.md          — Tech Architect: typed contract, schema/migrations, test charter, threat model
  test_plan.md     — Verify Engine: coverage matrix + run results
  security.md      — Security Agent: findings (only when story is sensitive)
  context_pack.md  — pre-digested per-service domain slice (replaces full re-reads of business_logic.md)
```

A story's stage is read from the board label (`stage:*`); the shard folder never changes.

---

## Two-axis label vocabulary

Labels are the **canonical vocabulary**. Agents reference them by exact name. **Agents never create labels.** Run `docs/v2_board_setup.md` before starting the pipeline.

| Axis | Labels |
|---|---|
| `stage:` | `prd`, `epic`, `ba`, `ux`, `tech`, `dev`, `test`, `security`, `blocked`, `done` |
| `lane:` | `be`, `fe` |

**`stage:backlog` is removed in V2.** Stories are born at `stage:ba` (registered by the Curator via the Administrator). Epics carry `stage:epic`. Pre-dev stories carry no `lane:` label (set at the dev/test boundary when the Administrator calls `set_lane`). `stage:blocked` is the loop-escalation target when an agent exceeds `MAX_ROUNDS` feedback loops.

Every issue carries exactly one `stage:*` label at a time. `lane:` is present only once an issue reaches `stage:dev` or later.

---

## Administrator — the single GitHub writer

**The Administrator is the only agent or process that calls `gh`.** Every other agent emits a transition request (HTTP `POST /transition` to the Administrator service) and receives a structured JSON response. No agent ever calls `gh` directly to mutate board state.

The Administrator exposes a fixed operation set:

| Operation | When |
|---|---|
| `register_epic` | Curator approves an epic |
| `register_story` | Curator proposes a story under an epic |
| `advance(story, from→to)` | Any stage approval/handoff — flips `stage:` label, updates board Status, appends summary to issue body |
| `set_lane(story, be\|fe)` | dev/test boundary |
| `flag_security(story, sensitive)` | Tech emits threat model |
| `gate_merge(story)` | Before `→done` — verifies all required CI checks are green |
| `epic_close_check(epic)` | A story reaches `done` |

**Invariants (all mechanically enforced):**

- **Single-writer.** The Administrator is the only caller of `gh`. No agent bypasses it for board mutations.
- **Single-driver.** Every mutating op checks that `requester` matches the issue's current GitHub assignee. If they differ, the service returns `409 Conflict` (`single_driver` error). Two agents or two people cannot simultaneously drive the same story.
- **Read-before-write idempotency.** Every mutating op queries current issue state before writing. If `advance` finds the issue already at the target stage, it returns `{status:"noop"}` without touching GitHub. Retried requests are safe.
- **Loop guard.** When an `advance` represents a feedback loop back to `dev` (from `test` or `security`), the Administrator increments a round counter. If the count exceeds `MAX_ROUNDS` (default 3), it escalates: flips stage to `blocked` instead of `dev` and returns `{status:"escalated"}`. The human must manually unblock before the pipeline can continue.
- **Never auto-create labels.** If a required label is absent, the service returns a `502` error with the label name. It never calls `gh label create`.

**Exceptions (read-only and PR operations):**
- `/sdlc-status` may call `gh` read-only (issue list queries) to display the pipeline dashboard.
- The build/verify engines may call `gh pr create`, `gh pr diff`, and `gh pr merge` for their own PRs. These are never used to mutate board state (labels, fields, issue body).

See `administrator/README.md` for the full HTTP API, request envelope schema, and response codes.

---

## Where things live

| Path | Owner | Purpose |
|---|---|---|
| `context/` | Humans | Domain knowledge all agents auto-load |
| `context/prd.md` | PRD agent (seed), human-owned | Product requirements document (once per project) |
| `context/project_idea.md` | PRD agent (seed), human-owned | High-level vision |
| `context/business_logic.md` | Human-owned (agent edits gated) | The deep domain doc every agent loads |
| `context/service_mapping.md` | Human (architecture session) | Master service decomposition — read-only to agents |
| `context/service_documentations/<svc>.md` | Append-only by Curator, BA, Tech; humans elsewhere | Per-service detail files |
| `context/architecture/` | Humans | Diagrams (e.g. `service-dependencies.png`) |
| `ux/app_map.md` | UX Planner (durable, append-only) | App-level UX map: journeys, routes, nav, endpoint bindings |
| `stories/us_<slug>/` | See artifact table above | All artifacts for one story — stable path for its entire life |
| `backlog/raw/` | Humans | Raw story dumps (input to Epic Curator) |
| `backlog/epics/` | Epic Curator | One `.md` per epic |
| `administrator/` | This repo | Administrator service (`server.mjs`, schema, `.env.example`) |
| `.claude/agents/` | This repo | Agent definition files (kebab-case, 10 total) |
| `.claude/commands/` | This repo | Slash commands (kebab-case, 11 total) |
| `docs/` | This repo | `v2_sdlc_plan.md`, `v2_board_setup.md`, other reference docs |
| `services/<svc>/` | Build engine (backend) | Backend product code — once stack is picked |
| `apps/web/modules/<svc>/` | Build engine (frontend) | Frontend product code — once stack is picked |
| `supabase/migrations/` | Build engine (backend) | Database migrations |
| `tests/<svc>/` and `tests/web/<svc>/` | Build + Verify engines | Product tests |

---

## Naming conventions

- **Files and directories:** `snake_case` lowercase. Exceptions: `CLAUDE.md`, `README.md` (required by tools).
- **`.claude/agents/` and `.claude/commands/` files use kebab-case** (e.g. `business-analyst.md`, `build-engine.md`, `sdlc-build.md`) to match the agent `name:` field convention. This is an intentional carve-out from the snake_case default.
- **Story ids:** `us_<short_snake_slug>`. E.g. `us_org_signup`.
- **Epic ids:** `epic_<short_snake_slug>`. E.g. `epic_onboarding`.
- **Service names** in `service_mapping.md` display as `PascalCase` (e.g. `Identity`, `Billing`); identifiers in code and file paths use `snake_case` (e.g. `identity`, `billing`).

---

## Stack

**TBD.** Run `/sdlc-stack` once — after your first story clears BA — to choose and record the stack here. Until this section is filled, the build/verify agents abort with a clear message.

---

## Agent ground rules

Every agent follows these:

1. **Context is mostly read-only.** `context/project_idea.md` and `context/service_mapping.md` are strictly read-only to agents. `context/business_logic.md` may be edited by `business-analyst` and `tech-architect` ONLY with explicit human approval per edit via `AskUserQuestion`. Silent edits are forbidden. Curator, build engine, and verify engine never edit `business_logic.md` — if a domain rule seems wrong, they raise an Open Question.
2. **Service descriptions are append-only by agents.** `business-analyst`, `epic-curator`, and `tech-architect` can append to `<!-- auto-managed: append-only -->` sections in `context/service_documentations/*.md`. They never touch `<!-- human-only -->` sections.
3. **Prior stages are contracts.** Tech Architect does not modify the BA spec. Build engine does not modify the tech story. Verify engine does not modify product code — it loops `verify→dev` instead.
4. **Decisions get logged.** Every non-trivial choice ends in a `## Decisions log` section with chosen option, rationale (quoted human), and rejected alternatives.
5. **Board is SSOT; never encode stage in file location.** The GitHub Projects board label (`stage:*`) is the canonical stage for a story. Agents validate stage from the board before acting; they never infer it from which folder a file is in.
6. **Reference by name.** Section numbers (`§<N>`), table names (`<ENTITY>`), service names (`<service>`) — verbatim, not paraphrased.
7. **Single-writer Administrator.** No agent calls `gh` to mutate board state. All board mutations go through the Administrator via `POST /transition`. Read-only `gh` and sanctioned `gh pr create|diff|merge` in the build/verify engines are the only non-Administrator `gh` calls.
8. **Loop-guard escalation.** Agents do not re-drive a story indefinitely. After `MAX_ROUNDS` feedback loops (default 3) the Administrator escalates to `stage:blocked` and the human must unblock manually.
9. **Read-before-write idempotency.** The Administrator always queries current issue state before writing. Any agent that discovers a story already in the target stage treats it as a no-op rather than a duplicate transition.
10. **Single-driver.** Only the story's current assignee may drive transitions. A 409 from the Administrator means someone else is driving — stop and coordinate with the team.

---

## Domain context

This is a blank template — no domain is baked in. Describe your product in [context/project_idea.md](context/project_idea.md) (the vision, seeded by the PRD agent) and [context/business_logic.md](context/business_logic.md) (the deep domain doc every agent loads on every run). Don't paraphrase domain rules into agent prompts — keep them in `business_logic.md` and link.

Your service decomposition lives in [context/service_mapping.md](context/service_mapping.md) and the per-service files under `context/service_documentations/`. Define however many services your product needs — there is no fixed count. Until these are authored, the tech-architect aborts with "service decomposition not yet authored", which is expected.

Each story also carries a `context_pack.md` — a pre-digested per-service slice that agents read instead of re-loading all of `business_logic.md` on every run.

---

## Frontmatter `status:` values (intra-stage fine-grained state)

The GitHub board label (`stage:*`) is the canonical stage for a story — not file location and not frontmatter. Frontmatter `status:` is used only for fine-grained state **within** a stage:

| Artifact | `status:` | Meaning |
|---|---|---|
| Epic | `ready-for-ba` | Curator finished; stories registered on board |
| User story spec | `needs-design` | BA finished; awaiting UX Planner |
| Per-story `ux.md` | `draft` | UX Planner written; awaiting tech design |
| Tech story | `draft` | Tech Architect finished; awaiting human approval to advance to dev |
| Tech story | `blocked-on-stack` | Design done conceptually but Stack section is TBD |
| Tech story | `needs_architecture_review` | Story doesn't fit current service decomposition |
| Tech story | `ready-for-verify` | Build engine done; awaiting verify engine |
| Tech story | `ready-to-merge` | Verify engine passed; PR ready for human review |
