# sdlc-pipeline-template

A reusable, **domain-agnostic automated SDLC pipeline** built on Claude Code subagents. **Twelve
pipeline agents** — PRD, Epic Curator, BA, Stack Picker, UX Planner, Scorer, Tech, Design Critic, Build engine,
Verify engine, Security, and the Administrator — each driven by a specialized subagent, with a human
approving every design-stage handoff and an **independent critic** reviewing the contract before code
is written, plus two **out-of-pipeline helpers** (Integration Researcher, Optimizer). The Build and
Verify engines are each parameterized per layer, so a story's flow runs them twice:
`Build(be) → Verify(be) → Build(fe) → Verify(fe)`, with the risk-triggered Security pass after.

This is a **blank template**. Point it at any product by filling in `context/`, replacing
`{{PRODUCT_NAME}}`, and picking the stack; the pipeline machinery works unchanged.

## Getting started

1. Open this directory in Claude Code.
2. Run **`/sdlc-init`** — it interviews you for the product name, GitHub owner, repo, and project
   board number, then sets `{{PRODUCT_NAME}}`, writes `administrator/.env`, creates the board
   labels/fields, and starts the Administrator with a health check. (Or do it by hand via
   **[CLAUDE.md](CLAUDE.md) → "Instantiating this template"**.)
3. Fill in the domain (`/sdlc-prd` + `context/`), then `/sdlc-epic` to form epics and stories from the PRD; pick the stack with `/sdlc-stack`; then run the per-story pipeline.

## The pipeline

| Command | Stage | Produces |
|---|---|---|
| `/sdlc-prd` | PRD (once per project) | `context/prd.md`; seeds `context/project_idea.md` + `business_logic.md` skeleton (no stories) |
| `/sdlc-epic` (or `<file\|all>`) | Epic curation | epics **and their stories**, derived top-down from the PRD (or bottom-up from a raw file) |
| `/sdlc-ba "<feature>"` | Business analysis | `stories/us_<slug>/spec.md` + flat screen list |
| `/sdlc-stack` | Stack — gate between BA and UX | `CLAUDE.md` Stack section: languages, frameworks, DB, test + DB-setup commands |
| `/sdlc-ux us_<slug>` | UX planning | `ux/app_map.md` (durable) + `stories/us_<slug>/ux.md` |
| `/sdlc-score` | MVP roadmap (batch, after UX) | `docs/mvp_roadmap.md`: epics ordered into release waves; tags epics `mvp:<wave>` |
| `/sdlc-tech us_<slug>` | Tech design | `stories/us_<slug>/tech.md` + `context_pack.md`; hands off to review (does not advance) |
| `/sdlc-tech-review us_<slug>` | Independent design review (gate) | `stories/us_<slug>/tech_review.md`; on pass owns the `tech→dev` advance + `flag_security` |
| `/sdlc-build <story> <layer>` | Implementation (`layer ∈ {be, fe}`) | code/tests/migrations on branch + PR |
| `/sdlc-verify <story> <layer>` | Verification (`layer ∈ {be, fe}`) | coverage matrix + diff review + hard AC-coverage gate + run results; merges on green |
| `/sdlc-security <story>` | Security (risk-triggered) | findings; blocks merge; loops to dev |
| `/sdlc-status` | — | pipeline dashboard |
| `/sdlc-research <service>` | _out of pipeline_ | `context/.../integrations/<service>.md`: third-party integration dossier |
| `/sdlc-optimize <pre-dev\|post-dev>` | _out of pipeline (advisory)_ | `docs/optimization/<checkpoint>.md`: token + capacity advice (no changes) |

## Key design points

- **Board = SSOT.** The GitHub Projects board is the single source of truth for every story's
  stage, lane, assignee, and status. There is no `work_in_progress/ → output/` file-move state
  machine (that V1 model is removed in V2).
- **Administrator = single GitHub writer.** All board mutations (label flips, status updates, issue
  body syncs) go through the Administrator service (`administrator/server.mjs`) via `POST
  /transition`. No other agent calls `gh` to mutate state.
- **Per-story artifact shards.** Every story's artifacts live at one stable path
  `stories/us_<slug>/` for its entire lifecycle — `spec.md`, `ux.md`, `tech.md`, `test_plan.md`,
  `security.md`, `context_pack.md`.

See [CLAUDE.md](CLAUDE.md) for the full conventions, the agent roster, the Administrator
contract, the two-axis label vocabulary, and the agent ground rules.

## Stack

**TBD** until you pick it. After your first story clears BA, run `/sdlc-stack` once to choose and
record the stack; until then the build/verify agents abort with a clear message.
