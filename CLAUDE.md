# Nanuna — Automated SDLC (V2)

This repository implements a **twelve-stage agent SDLC pipeline** for your product, plus two
out-of-pipeline helper agents (integration research and optimization advice):

```
✋ PRD → ✋ Epic Curator → ✋ BA → ✋ Stack → ✋ UX Planner → ✋ Scorer → ✋ Tech → 🔍 Design Critic
                                                       │
                            ⚙ Optimizer (advice — pre-dev checkpoint)
                                                       │
         ⚙ dev(be) → ⚙ verify(be) → ⚙ dev(fe) → ⚙ verify(fe)
                                                       │
                              (sensitive?) → ⚙ Security
                                                       │
                            ⚙ Optimizer (advice — post-dev checkpoint)
                                                       │
                                          ✋ PR review → done

Out of pipeline (on demand):  🔎 /sdlc-research  ·  📊 /sdlc-optimize  ·  📋 /sdlc-status
```

A ✋ marks a **hard human approval gate**; 🔍 marks the **independent design-review gate**; a ⚙ marks an **autonomous** (subagent) stage.  
The **Administrator** is the single GitHub writer invoked at every transition, and it owns the
pinned `📋 Project Context` issue that mirrors the durable project context.

Design stages (PRD → Tech) are interactive and run in a human's main session. The **Design Critic** then reviews the locked contract with fresh, independent eyes before any code is written — the agent that wrote the design is not the one that clears it. Build stages (dev, verify, security) are autonomous subagents; Verify additionally reviews the diff and enforces a hard acceptance-coverage gate. The Administrator absorbs all GitHub bookkeeping so interactive agents stay pure. The **Optimizer** is advisory only — it analyses and reports, never mutating any artifact.

The product itself does not live in this repo yet — the SDLC scaffolding ships first. Real product code will land in `services/<svc>/`, `apps/web/modules/<svc>/`, and `supabase/migrations/` once the stack is picked.

---

## Instantiating this template

This repo ships empty. To point it at a real product:

**The fast path — `/sdlc-init`.** Run `/sdlc-init` once. It first asks the **project type**:

- **Existing platform** (improving a product that already has a repo + board) → it interviews you for the product name, GitHub owner, repo, and project-board number, then does steps 1–4 below: replaces `Nanuna`, writes `administrator/.env` (with a generated `ADMIN_TOKEN`), creates the board labels + project fields from `docs/v2_board_setup.md`, and starts the Administrator with a health check.
- **New product** → the repo + board are created **after the PRD** (so the product gets its own repo with everything inside it). The first `/sdlc-init` run only sets the name, writes `.env`, and starts the Administrator. You then run `/sdlc-prd`, and **re-run `/sdlc-init`** — it calls the Administrator's `create_project` op to create the repo, board, and labels and move the artifacts into the new repo.

It does **not** do the domain + stack steps — those stay with you, `/sdlc-prd`, and `/sdlc-stack`. Re-run-safe; degrades gracefully if `gh` isn't authed yet.

What `/sdlc-init` automates (and you can still do by hand):

1. **Set the product name.** Replace `Nanuna` everywhere with your product's name. On macOS:
   `grep -rl 'Nanuna' . | xargs sed -i '' 's/Nanuna/YourProduct/g'`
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
| 0 | **PRD** | `prd.md` | ✋ Interactive | `/sdlc-prd` | Turns a business idea into a PRD; seeds `context/` once per project. Does **not** create stories. |
| 1 | **Epic Curator** | `epic-curator.md` | ✋ Interactive | `/sdlc-epic` | **Top-down:** reads the PRD, forms epics, then generates their stories; registers both via Administrator |
| 2 | **Business Analyst** | `business-analyst.md` | ✋ Interactive | `/sdlc-ba` | Deepens a single story into spec + flat screen list; emits `stories/us_<slug>/spec.md` |
| 3 | **Stack Picker** | `stack-picker.md` | ✋ Interactive (run once) | `/sdlc-stack` | Stack-decision **gate** between BA and UX; writes this file's **Stack** section and records it on the board |
| 4 | **UX Planner** | `ux-planner.md` | ✋ Interactive | `/sdlc-ux` | Synthesizes accumulated flat screens into the app-level UX map + per-story `ux.md` |
| 5 | **Scorer** | `scorer.md` | ✋ Interactive (batch) | `/sdlc-score` | After UX: scores epics and writes the **epic-level MVP roadmap** (`docs/mvp_roadmap.md`); tags epics `mvp:<wave>` |
| 6 | **Tech Architect** | `tech-architect.md` | ✋ Interactive | `/sdlc-tech` | Designs backend + frontend; emits typed contract, schema, test charter, threat model. **Does not advance** — hands to the critic. |
| 7 | **Design Critic** | `design-critic.md` | 🔍 Independent gate | `/sdlc-tech-review` | Fresh-context adversarial review of `tech.md` vs `spec.md`; **owns the `tech→dev` advance + `flag_security`** on a clean pass |
| 8 | **Build engine** | `build-engine.md` | ⚙ Autonomous | `/sdlc-build <story> <layer>` | Implements code/tests/migrations for `layer ∈ {be, fe}`; opens a PR |
| 9 | **Verify engine** | `verify-engine.md` | ⚙ Autonomous | `/sdlc-verify <story> <layer>` | Coverage matrix from test charter; **reviews the diff**; **hard AC-coverage gate**; runs suite; merges on green |
| 10 | **Security** | `security.md` | ⚙ Autonomous (risk-triggered) | `/sdlc-security <story>` | Authorized testing of the threat-model pain points; confirmed findings block merge |
| 11 | **Administrator** | _(service)_ | Deterministic | _(invoked via HTTP POST)_ | The only `gh` caller; executes all board mutations and owns the context issue; can create a new project repo |

The **Tech gate is the pivot**: it emits the machine-enforceable outputs (typed contract, threat-model flag, test charter). Because everything after it is autonomous, the contract is **independently reviewed by the Design Critic** before it locks — that gate is what makes the downstream autonomy safe.

### Out-of-pipeline helpers

These run on demand and are **never** board stages:

| Agent | File | Command | Purpose |
|---|---|---|---|
| **Integration Researcher** | `integration-researcher.md` | `/sdlc-research <service>` | Deep web research on a third-party integration; writes `context/service_documentations/integrations/<service>.md`. No `gh`, no board. |
| **Optimizer** | `optimizer.md` | `/sdlc-optimize <pre-dev\|post-dev>` | **Advisory only — makes no changes.** Reports token-reduction opportunities + effort/team-capacity estimates at two checkpoints (before any coding; after BE/FE dev). Writes only `docs/optimization/<checkpoint>.md`. |

Plus the one-time bootstrap agent **Init** (`init.md`, `/sdlc-init`).

---

## How to use

**Stage 0 — PRD (once per project).**
```
/sdlc-prd
```
Interview-driven. Produces `context/prd.md`; seeds `context/project_idea.md` and a `context/business_logic.md` skeleton. It does **not** create stories. For a brand-new project, the project repo is created right after the PRD is approved (see `/sdlc-init`).

**Stage 1 — Epic curation (top-down).**
```
/sdlc-epic                     # default: derive epics + stories from the PRD
/sdlc-epic <source>.md         # bottom-up from a human-authored raw file (or: all)
```
By default the Curator reads `context/prd.md`, **forms epics first**, then **generates the user stories under each epic** (writing `backlog/epics/epic_<slug>.md` and a record at `backlog/raw/from_prd.md`). The Administrator registers each epic and its stories on the board (`stage:epic` / `stage:ba`).

**Stage 2 — Business Analysis.** Take a story from an epic (or propose one directly):
```
/sdlc-ba "<feature idea in plain English>"
```
Produces `stories/us_<slug>/spec.md`. The Administrator advances the story to `stage:ux`.

**Stack — the gate after BA, before UX.**
```
/sdlc-stack
```
Interview-driven; runs **once per project** as a pipeline **gate**: the first story cannot advance past BA into UX until the stack is chosen. Chooses the product stack (languages, frameworks, DB, the test + DB-setup commands) honoring the PRD's stack constraints, writes the **Stack** section of this file, and records the decision on the board (and in the context issue) via the Administrator. Until it runs, the build/verify/security agents abort by design.

**Stage 3 — UX Planning.**
```
/sdlc-ux us_<slug>             # or: /sdlc-ux --batch  (re-synthesis pass over all accumulated screens)
```
Produces/updates `ux/app_map.md` (durable, append-only app-level map) and `stories/us_<slug>/ux.md`. The Administrator advances to `stage:tech`.

**Scorer — MVP roadmap (batch, after UX).**
```
/sdlc-score
```
After UX has shaped the screens, the Scorer ranks the **epics** by value vs effort/risk/dependencies and writes the epic-level MVP roadmap to `docs/mvp_roadmap.md`, ordering epics into **MVP / Wave 2 / Wave 3**. It tags each epic with an `mvp:<wave>` label via the Administrator. This informs which epics' stories you take through Tech and build first.

**Stage 4 — Tech Design.**
```
/sdlc-tech us_<slug>
```
Reads `stories/us_<slug>/spec.md` and `stories/us_<slug>/ux.md`. Produces `stories/us_<slug>/tech.md` (typed contract + schema + test charter + threat model) and `context_pack.md`. Also auto-appends to `context/service_documentations/<service>.md` for any new public APIs / events / cross-service deps. It runs an author self-review but **does not advance the board** — it hands off to the independent design review.

**Design review — the independent gate (before any code).**
```
/sdlc-tech-review us_<slug>
```
A fresh-context critic that did **not** write the design reviews `tech.md` against `spec.md`: AC/EDGE coverage, contract completeness, concurrency vs golden races, threat-model correctness (catching an under-set sensitivity flag), schema safety, multi-tenancy, idempotency. Writes `stories/us_<slug>/tech_review.md`. On **block**, you re-run `/sdlc-tech` to fix; on **pass**, the critic emits `advance(tech→dev)` + `flag_security` (the advance the architect deliberately doesn't own). This independent gate is what makes the downstream autonomy safe.

**Optimizer — pre-dev advice (recommended, before any coding).**
```
/sdlc-optimize pre-dev
```
With all design done and before build starts, the Optimizer **advises** (it changes nothing): where context loading can be trimmed to save tokens, and an effort + team-capacity estimate so you can plan the build waves. Writes `docs/optimization/pre-dev.md`.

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

**Optimizer — post-dev advice (after BE/FE development).**
```
/sdlc-optimize post-dev
```
After the lanes are built, the Optimizer **advises** again (no changes): realised vs estimated effort, capacity learnings for the next wave, and any remaining token-loading cleanups. Writes `docs/optimization/post-dev.md`.

**Anytime / out of pipeline:**
```
/sdlc-status                   # pipeline dashboard — board counts per stage
/sdlc-research <service>       # deep research on a third-party integration → context/.../integrations/<service>.md
/sdlc-optimize <pre-dev|post-dev>   # advisory token + capacity report
```
`/sdlc-research` and `/sdlc-optimize` are **not** pipeline stages — they run on demand and never touch the board.

---

## Board = SSOT; story artifacts at stable shard paths

**The GitHub Projects board is the single source of truth (SSOT) for every story's stage, lane, assignee, and status.** File location is no longer state. There is no `work_in_progress/ → output/` state machine (that V1 model is deleted in V2).

Each story's artifacts live at one stable shard path for its entire lifecycle:

```
stories/us_<slug>/
  spec.md          — Business Analyst: story spec, ACs, flat screen list
  ux.md            — UX Planner: per-story UX delta (screen flows, component decisions)
  tech.md          — Tech Architect: typed contract, schema/migrations, test charter, threat model
  tech_review.md   — Design Critic: independent review verdict + findings (gates tech→dev)
  context_pack.md  — pre-digested per-service domain slice (read by build/verify/security instead of full business_logic.md)
  test_plan.md     — Verify Engine: coverage matrix, code-review findings, run results
  security.md      — Security Agent: findings (only when story is sensitive)
```

A story's stage is read from the board label (`stage:*`); the shard folder never changes.

---

## Two-axis label vocabulary

Labels are the **canonical vocabulary**. Agents reference them by exact name. **Agents never create labels.** Run `docs/v2_board_setup.md` before starting the pipeline.

| Axis | Labels |
|---|---|
| `stage:` | `prd`, `epic`, `ba`, `stack`, `ux`, `tech`, `dev`, `test`, `security`, `blocked`, `done` |
| `lane:` | `be`, `fe` |
| `type:` | `epic`, `user-story`, `context` |
| `mvp:` | `mvp`, `wave-2`, `wave-3` (set by the Scorer on epics) |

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
| `register_context` / `update_context(section)` | Creates and keeps fresh the pinned `📋 Project Context` issue (Problem / Capabilities / Stack / Epics / MVP roadmap / Decisions) |
| `set_mvp_wave(epic, wave)` | Scorer tags an epic with its MVP roadmap wave |
| `create_project(repo)` | New-project bootstrap — creates the repo + board + labels (only for brand-new products) |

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
| `context/service_documentations/integrations/<svc>.md` | Integration Researcher (`/sdlc-research`) | Third-party integration research dossiers |
| `context/architecture/` | Humans | Diagrams (e.g. `service-dependencies.png`) |
| `ux/app_map.md` | UX Planner (durable, append-only) | App-level UX map: journeys, routes, nav, endpoint bindings |
| `stories/us_<slug>/` | See artifact table above | All artifacts for one story — stable path for its entire life |
| `backlog/raw/` | Humans (and `from_prd.md` written by the Curator) | Raw story dumps; `from_prd.md` is the Curator's generated record |
| `backlog/epics/` | Epic Curator | One `.md` per epic (epics + their generated stories) |
| `docs/mvp_roadmap.md` | Scorer (`/sdlc-score`) | Epic-level MVP roadmap (release waves) |
| `docs/optimization/<checkpoint>.md` | Optimizer (`/sdlc-optimize`) | Advisory token + capacity reports (advisory only) |
| `administrator/` | This repo | Administrator service (`server.mjs`, schema, `.env.example`) |
| `.claude/agents/` | This repo | Agent definition files (kebab-case, 14 total incl. `init.md`) |
| `.claude/commands/` | This repo | Slash commands (kebab-case, 15 total) |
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

**Chosen 2026-06-26 via `/sdlc-stack`.** TypeScript everywhere, API-first (a future native mobile app reuses the same backend), Supabase/Postgres data layer. The build/verify/security/tech agents consume this section directly.

### Languages & frameworks

| Layer | Choice |
|---|---|
| **Language** | TypeScript (Node 20+) across backend, frontend, and shared packages |
| **Backend** | NestJS — one module per service (`identity`, `profiles`, `scheduling`, `childcare`, `billing`, `payments`, `notifications`); DI + guards enforce the §3 role/tenant authz spine |
| **Frontend** | Next.js (React) — App Router; i18n for **Georgian + English**; target **WCAG AA** |
| **Database** | Supabase (managed **Postgres**) — also auth, storage (child photos), and RLS reinforcing §3 tenant scoping |
| **Data access / migrations** | **Drizzle ORM** (drizzle-kit) — SQL emitted to `supabase/migrations/`; used for the partial-unique / exclusion constraints the golden races need (§M+3.1/3.2/3.3/3.6) |
| **Monorepo** | **pnpm** workspaces + **Turborepo** task caching |
| **Testing** | **Vitest** (unit/integration, backend + frontend) + **Playwright** (e2e web flows); concurrency/golden-race tests use real parallel transactions |

### Commands (consumed by build/verify agents)

```
# Package manager
pnpm install

# DB setup (clean local Postgres with all migrations applied) — run before the suite
supabase start            # boots local Supabase (Postgres) once
supabase db reset         # drops + recreates the DB and applies supabase/migrations/ (+ seed)

# Generate a migration from Drizzle schema changes
pnpm drizzle-kit generate # writes SQL into supabase/migrations/

# Test command (full suite)
pnpm test                 # Vitest unit + integration across the workspace
pnpm test:e2e             # Playwright end-to-end (web)
```

> **Canonical for agents:** **DB-setup command** = `supabase db reset` (after `supabase start`). **Test command** = `pnpm test` (add `pnpm test:e2e` for browser flows).

### Hosting / infra

- **Frontend:** Next.js on **Vercel**.
- **Backend API:** NestJS is a long-running Node server → deployed as a **container on Fly.io** (default; revisable — *not* Vercel serverless or Supabase Edge Functions). 
- **Data/auth/storage:** **Supabase**.

### Third-party services

- **Email (transactional):** **Resend** — v1's only notification channel (verification, booking confirmation + 2h reminder, settlement receipt). TS SDK + React Email templating.
- **Payment processor:** **DEFERRED — undecided.** Must support **GEL** + **card tokenization** (PCI: store only an opaque token). Resolve via `/sdlc-research <processor>` then update this section. The `epic_wallet_payments` stories are `blocked_on: stack` until then.

### Decisions log

| Decision | Chosen | Rationale | Rejected |
|---|---|---|---|
| Backend | TypeScript + NestJS | Modules map onto the 7 services; shared types with FE + future mobile; built-in DI/guards for §3 authz | TS+Fastify (more wiring); Python+FastAPI (splits language from FE/mobile) |
| Frontend | Next.js (React) | SSR/routing/i18n built in (Georgian+English), Vercel-native, large ecosystem | Remix (smaller ecosystem); React+Vite SPA (no SSR, more wiring) |
| Database | Supabase (Postgres) | Template already targets `supabase/migrations/`; managed PG + auth + storage + RLS for §3; least ops | Self-managed Postgres (more infra, diverges from template) |
| Data access | Drizzle ORM | TS-first, thin, SQL-like; strong on advanced PG constraints the golden races need | Prisma (weaker exclusion/partial-unique); raw SQL (less type safety) |
| Hosting | Vercel + Supabase (+ Fly.io for the API) | Least ops for a single-location v1; API needs a long-running container host | Containers-only (more setup); AWS (overkill for v1) |
| Email | Resend | Best TS DX + templating for the notifications service | Postmark (more setup); SES (rawer DX); defer (would block notifications epic) |
| Monorepo | pnpm + Turborepo | Fast, disk-efficient, task caching across apps/services/packages | npm workspaces (no caching); Nx (heavier) |
| Testing | Vitest + Playwright | Fast TS-native unit/integration + real e2e; supports parallel-transaction race tests | Jest+Playwright (slower in TS/ESM); Vitest-only (no e2e) |
| Payment processor | **Deferred to `/sdlc-research`** | PRD §8 says research later; needs GEL + PCI tokenization verification | Picking Stripe/BoG/TBC blind before research |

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
