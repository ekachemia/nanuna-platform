# {{PRODUCT_NAME}} — Automated SDLC

This repository implements a five-stage SDLC pipeline for your product:

```
Epic Curation  →  Business Analysis  →  Tech Design  →  Implementation  →  Testing
```

Claude Code subagents drive each stage; humans approve at each handoff. The interactive stages (Curator, BA, Tech) interview the human, challenge contradictions with the domain, and present options for non-trivial decisions. The autonomous stages (Dev, Test) read prior artifacts as contracts and stop-and-ask when they hit hard cases.

The product itself does not live in this repo yet — the SDLC scaffolding ships first. Real product code will land in `src/<service>/` once the stack is picked.

## Instantiating this template

This repo ships empty. To point it at a real product:

1. **Set the product name.** Replace `{{PRODUCT_NAME}}` everywhere with your product's name. On macOS:
   `grep -rl '{{PRODUCT_NAME}}' . | xargs sed -i '' 's/{{PRODUCT_NAME}}/YourProduct/g'`
2. **Configure GitHub mirroring (optional).** Set `<GH_OWNER>` and `<PROJECT_NUMBER>` in the "GitHub issue ownership" section below to your org/user and project-board number. If you don't want a board, skip the agents' GitHub steps entirely — the local file-movement state machine is the source of truth.
3. **Fill in the domain.** Populate `context/project_idea.md`, `context/business_logic.md`, and `context/service_mapping.md`, then add one file per service under `context/service_documentations/` (copy `_template.md`). The fill-in prompts in each skeleton tell you what's expected.
4. **Pick the stack.** Run the first story — "pick the product stack" — through `/sdlc-ba`; until the Stack section below is filled, the dev/test agents abort by design.

Everything else — the five agents, the slash commands, the file-movement state machine, the engineering skills — works unchanged.

## How to use

**Stage 0 — Epic curation.** If you have a raw backlog of user stories:
```
# 1. drop your raw stories at work_in_progress/backlog/raw/<source>.md
# 2. run:
/sdlc-epic <source>.md         # or /sdlc-epic all
```
Produces `work_in_progress/backlog/epics/epic_<slug>.md` with proposed individual stories + full "Logic of combination" transparency. Also auto-updates `context/service_documentations/<service>.md` (append-only) with new entities/workflows the epic mentions.

**Stage 1 — Business Analysis.** Take a story (from an epic, or directly from your head) and deepen it:
```
/sdlc-ba "<feature idea in plain English>"
```
Produces `work_in_progress/user_stories/us_<slug>.md`. Approve by `mv`ing the file to `output/user_stories/`.

**Stage 2 — Tech Design.**
```
/sdlc-tech us_<slug>
```
Reads from `output/user_stories/`. Produces `work_in_progress/tech_stories/us_<slug>.md`. Auto-updates `service_documentations/<service>.md` for any new public APIs / events / cross-service deps. Approve by `mv`ing to `output/tech_stories/`.

**Stage 3 — Implementation.**
```
/sdlc-dev us_<slug>
```
Reads from `output/tech_stories/`. Writes code to `src/<service>/` and tests to `tests/<service>/`. Moves the tech story from `output/tech_stories/` to `work_in_progress/code/` to signal "code written, awaiting test." Aborts if Stack section below is `TBD`.

**Stage 4 — Testing.**
```
/sdlc-test us_<slug>
```
Reads code from `src/`, tech story from `work_in_progress/code/`. Builds coverage matrix, fills gaps, runs suite. On green: moves tech story to `output/code/` and test plan to `output/test_plans/`. On failure: leaves both in WIP.

**Anytime:**
```
/sdlc-status
```
Pipeline dashboard — counts artifacts at each stage.

## Where things live

| Path | Owner | Purpose |
|---|---|---|
| `context/` | Humans | Domain knowledge ALL agents auto-load — read-only to agents |
| `context/business_logic.md` | Humans | The deep domain doc |
| `context/project_idea.md` | Humans | High-level vision |
| `context/service_mapping.md` | Humans (architecture session) | Master service decomposition — table-to-service map. Every agent reads. |
| `context/service_documentations/<service>.md` | Auto-managed by curator + tech-architect (append-only) + humans (other sections) | Per-service detail files — one per service you define. |
| `context/architecture/` | Humans | Diagrams (e.g. service-dependencies.png) |
| `.claude/agents/` | This repo | One file per agent (5 total) |
| `.claude/commands/` | This repo | Slash commands that invoke agents |
| `work_in_progress/backlog/raw/` | Humans | Raw user story dumps |
| `work_in_progress/backlog/epics/` | Curator agent | One `.md` per epic |
| `work_in_progress/user_stories/` | BA agent (input) → approved by human moving to output | Specs in flight |
| `work_in_progress/tech_stories/` | Tech-architect (input) → approved by human moving to output | Designs in flight |
| `work_in_progress/code/` | Developer (output marker) → approved by tester moving to output | Tech story tracker for code being written/tested |
| `work_in_progress/test_plans/` | Tester (output marker) → approved by tester moving to output | Test plans in flight |
| `output/user_stories/` | Approved by human | Tech-architect reads from here |
| `output/tech_stories/` | Approved by human | Developer reads from here |
| `output/code/` | Tester moves on green | Shipped feature trackers |
| `output/test_plans/` | Tester moves on green | Final test plans |
| `src/<service>/` | Developer | Product code, organized by service (once stack picked) |
| `tests/<service>/` | Developer + Tester | Product tests |

## File movement = state machine

Files **physically move** between `work_in_progress/` and `output/` as they progress. This replaces frontmatter `status:` for stage transitions:

```
backlog/raw/         → curator → backlog/epics/  (epics stay in WIP — they're organizing structures)
                                       ↓
                             [human picks story]
                                       ↓
                              BA → work_in_progress/user_stories/
                                       ↓
                              [human approves → mv to output/user_stories/]
                                       ↓
                              tech-architect → work_in_progress/tech_stories/
                                       ↓
                              [human approves → mv to output/tech_stories/]
                                       ↓
                              developer → src/<service>/ + tracker → work_in_progress/code/
                                       ↓
                              tester → work_in_progress/test_plans/
                                       ↓
                              [tester moves to output/ on green]
```

## GitHub issue ownership

Local file location is the canonical state for stage transitions. GitHub issues on `<GH_OWNER>/projects/<PROJECT_NUMBER>` mirror that state so progress is visible on the project board, and so cross-stage checks (e.g. "is this epic fully BA'd?") have something to query.

> **Optional.** Set `<GH_OWNER>` and `<PROJECT_NUMBER>` (see "Instantiating this template") before using these steps. If you're not using a project board, the agents' GitHub steps can be skipped — nothing in the pipeline depends on them; the file-movement state machine above is the source of truth.

| Issue type | Created by | Closed by |
|---|---|---|
| `type:epic` at `stage:backlog` | `epic-curator` Phase 5C | `business-analyst` Picker A step 6 (when every sibling story reaches `[Tech]` or is marked `dropped`) |
| `type:user-story` at `stage:backlog` | `epic-curator` Phase 5C (1 placeholder per proposed story) | Human, by bumping the label to `stage:ba` when starting work on the story |
| `type:user-story` at `stage:ba` | Human (when starting `/sdlc-ba`, either by bumping the backlog placeholder or opening a fresh issue) | `business-analyst` Picker A step 4 |
| `type:user-story` at `stage:tech` | `business-analyst` Picker A step 5 | `tech-architect` Picker A step 4 |
| `type:user-story` at `stage:dev` | `tech-architect` Picker A step 5 | (future: `developer`) |

Labels in use: `type:epic`, `type:user-story`, `stage:backlog`, `stage:ba`, `stage:tech`, `stage:dev`, `stage:done`, `service:<name>`, and `dropped` (manual — used to exclude a story from the epic-close check without removing it from the epic file). Every user-story issue should carry exactly one `stage:*` label and one `service:*` label.

`gh` is the only sanctioned channel for agents to touch GitHub. Each agent's handoff picker is the only place that should call `gh`. Never auto-create labels.

### Every auto-created issue must

`gh issue create` alone produces an unassigned issue not on any project board. Every agent that creates an issue MUST also:

1. **Assign to `@me`** — include `--assignee @me` on every `gh issue create`. Never hardcode a specific GitHub handle; the assignee is whoever invoked the agent.
2. **Add to the project immediately** — run `gh project item-add <PROJECT_NUMBER> --owner <GH_OWNER> --url <issue-url>` right after capturing the new issue's URL. Capture the returned item id for step 3.
3. **Set the project Status field** — when the new issue is created, set Status to `Todo`. When closing an issue and flipping `stage:X` → `stage:done`, also set its project Status to `Done`. Discover the project's Status field id and the Todo/Done option ids once per session via `gh project field-list <PROJECT_NUMBER> --owner <GH_OWNER> --format json`; cache them for the rest of the picker.

Skipping any of these produces orphan issues — unassigned, off-board, or with stale Status. Picker steps that say "Status=Todo" or "Status=Done" refer to this project field, not just a label.

## Naming conventions

- **Files and directories**: `snake_case` lowercase. Exceptions: `CLAUDE.md`, `README.md` (required by tools).
- **Story ids**: `us_<short_snake_slug>`. E.g. `us_org_signup`.
- **Epic ids**: `epic_<short_snake_slug>`. E.g. `epic_onboarding`.
- **Service names** in `service_mapping.md` display as `PascalCase` (e.g. `Identity`, `Billing`); identifiers in code and file paths use `snake_case` (e.g. `identity`, `billing`).

## Stack

**TBD.** The first story run through this SDLC will be "Pick the product's stack." Until then, dev/test agents abort with a clear message.

## Agent ground rules

Every agent follows these:

1. **Context is mostly read-only.** `context/project_idea.md` and `context/service_mapping.md` are strictly read-only to agents. `context/business_logic.md` may be edited by `business-analyst` and `tech-architect` ONLY with explicit human approval per edit via `AskUserQuestion`. Silent edits are forbidden. Curator, developer, and tester never edit `business_logic.md` — if a domain rule seems wrong, they raise an Open Question.
2. **Service descriptions are append-only by agents.** `business-analyst`, `epic-curator`, and `tech-architect` can append to `<!-- auto-managed: append-only -->` sections in `context/service_documentations/*.md`. They never touch `<!-- human-only -->` sections.
3. **Prior stages are contracts.** Tech-architect doesn't modify user stories. Developer doesn't modify tech stories. Tester doesn't modify code without flagging.
4. **Decisions get logged.** Every non-trivial choice ends in a `## Decisions log` section with chosen option, rationale (quoted human), and rejected alternatives.
5. **File location = state.** An item in `work_in_progress/` is in-flight; in `output/` it's approved. Agents validate location before acting.
6. **Reference by name.** Section numbers (`§<N>`), table names (`<ENTITY>`), service names (`<service>`) — verbatim, not paraphrased.

## Domain context

This is a blank template — no domain is baked in. Describe your product in [context/project_idea.md](context/project_idea.md) (the vision) and [context/business_logic.md](context/business_logic.md) (the deep domain doc every agent loads on every run). Don't paraphrase domain rules into agent prompts — keep them in `business_logic.md` and link.

Your service decomposition lives in [context/service_mapping.md](context/service_mapping.md) and the per-service files under `context/service_documentations/`. Define however many services your product needs — there is no fixed count. Until these are authored, the tech-architect aborts with "service decomposition not yet authored", which is expected.

## Frontmatter `status:` values (still used within files)

While file location is the canonical state for stage transitions, frontmatter `status:` is still useful for fine-grained state within a stage:

| Artifact | `status:` | Meaning |
|---|---|---|
| Epic | `ready-for-ba` | Curator finished |
| User story | `needs-design` | BA finished, awaiting human approval |
| Tech story | `needs-dev` | Architect finished, awaiting human approval |
| Tech story | `blocked-on-stack` | Design done conceptually but stack missing |
| Tech story | `needs_architecture_review` | Story doesn't fit current service decomposition |
| Tech story | `ready-for-test` | Dev done, in `work_in_progress/code/` |
| Tech story | `ready-to-merge` | Tests passed, in `output/code/` |
