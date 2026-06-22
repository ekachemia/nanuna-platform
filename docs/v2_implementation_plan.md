# V2 SDLC Template — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert this V1 SDLC template into the V2 design described in `v2_sdlc_plan.md` — board-as-SSOT, a single-writer Administrator service, a de-duplicated build+verify engine, and four new agents (PRD, UX Planner, Security, Administrator) — while folding in the seven robustness fixes settled with the owner.

**Architecture:** Stage/lane state moves off the filesystem onto a GitHub Projects board (the SSOT). A **thin always-on Administrator service** becomes the only writer to GitHub; every other agent emits a typed *transition request* to it. The five V1 agents lose their `gh` choreography; the developer/tester pair collapses into one parameterized `build`/`verify` engine instantiated per layer (`be`/`fe`). Each story's artifacts live at one stable path `stories/us_<slug>/`. The `work_in_progress/ → output/` move is deleted.

**Tech Stack:** Claude Code subagents (markdown prompts) + slash commands; a small Node 20 (stdlib `http` + `gh` CLI shell-outs) Administrator service; GitHub Projects v2 + Issues via `gh`. Product stack remains `TBD` (picked via the dedicated `/sdlc-stack` step, after the first story clears BA).

## Global Constraints

- **Owner-settled decisions (binding):**
  - Administrator runtime = **thin always-on local service** holding `gh` auth; agents call it over HTTP, never call `gh` themselves.
  - UX Planner = **owns its batch lifecycle**: on invocation it finds the open batch or **creates one if none exists**, accumulates flat screens into it, and re-synthesizes `ux/app_map.md`.
  - Sequence = **plan approved before any file is written** (this document).
- **Seven robustness fixes to fold in** (from the assessment):
  1. Every feedback loop (`verify→dev`, `security→dev`) carries a **max-round counter; on exceed → escalate to a human gate** (`stage:blocked`).
  2. Typed contract is a **pluggable slot** with one default chosen when the stack is picked; until then contract conformance CI is advisory.
  3. UX Planner split into **per-story "fits app_map?" gate pass** + **batch re-synthesis** (the batch lifecycle above).
  4. Context pack has a **defined producer** (a sub-step of the Tech stage) and a **fixed schema**.
  5. Administrator ops are **idempotent via read-before-write** (a precondition check, not post-hoc reconciliation).
  6. **Behavior-change notes** documented: `stage:backlog` dropped (stories born at `stage:ba`); pre-dev stories carry no `lane:`.
  7. **Stack selection has an explicit home**: PRD captures stack *constraints*; the decision stays a gated bootstrap step.
- **Naming:** files/dirs `snake_case` (except `CLAUDE.md`, `README.md`); story ids `us_<short_snake_slug>`; epic ids `epic_<short_snake_slug>`; services display `PascalCase`, identifiers `snake_case`.
- **`gh` discipline:** only the Administrator service calls `gh`. Never auto-create labels. Never use `--force`/`--no-verify`.
- **Append-only service docs:** only `<!-- auto-managed: append-only -->` sections; never touch `<!-- human-only -->`.
- This repo is **not currently a git repo** and the domain is blank — these are *authoring* tasks, not data migrations. `git init` is Task 0.

---

## File map (what gets created / changed / deleted)

**Created**
- `administrator/README.md` — Administrator contract + operation API (§6 of the plan, made concrete)
- `administrator/server.mjs` — reference thin always-on service implementing the operation set over `gh`
- `administrator/transition_request.schema.json` — the request envelope every agent emits
- `administrator/.env.example` — `ADMIN_PORT`, `GH_OWNER`, `PROJECT_NUMBER`, `ADMIN_TOKEN`
- `.claude/agents/prd.md`, `.claude/agents/ux_planner.md`, `.claude/agents/security.md`
- `.claude/agents/build_engine.md`, `.claude/agents/verify_engine.md`
- `.claude/commands/sdlc-prd.md`, `sdlc-ux.md`, `sdlc-security.md`, `sdlc-build.md`, `sdlc-verify.md`
- `ux/app_map.md` (skeleton), `ux/batches/README.md`
- `stories/README.md` (explains the per-story shard layout + `_template/`)
- `stories/_template/` — `spec.md`, `ux.md`, `tech.md`, `test_plan.md`, `security.md`, `context_pack.md` skeletons
- `docs/v2_board_setup.md` — exact human-run `gh label create` + project-field commands
- `docs/v2_ci_gates.md` — the mechanical gates `gate_merge` requires green
- `context/prd.md` (skeleton)

**Modified**
- `CLAUDE.md` — rewritten to V2 (board SSOT, roster, Administrator, ground rules)
- `README.md` — V2 roster + command table
- `.claude/agents/epic-curator.md`, `business-analyst.md`, `tech-architect.md` — strip `gh`; emit transition requests; new outputs
- `.claude/commands/sdlc-epic.md`, `sdlc-ba.md`, `sdlc-tech.md`, `sdlc-status.md` — repoint to `stories/` + Administrator
- `v2_sdlc_plan.md` — add a §15 recording the seven fixes + the three owner decisions

**Deleted**
- `.claude/agents/developer.md`, `.claude/agents/tester.md` (replaced by build/verify engines)
- `.claude/commands/sdlc-dev.md`, `sdlc-test.md`
- `work_in_progress/` and `output/` trees (state now on the board)

---

## Task 0: Repo init + safety snapshot

**Files:** none created; initializes git.

- [ ] **Step 1:** `git init` and make the baseline commit so the V1→V2 rewrite is reversible.

```bash
cd /Users/z/Desktop/SDLC-template-main
git init
printf '.DS_Store\nadministrator/node_modules/\nadministrator/.env\n' >> .gitignore
git add -A && git commit -m "chore: snapshot V1 template before V2 migration

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

- [ ] **Step 2: Verify** `git log --oneline` shows one commit and `git status` is clean.

---

## Task 1: Board model setup doc (human-run, no auto-create)

**Files:** Create `docs/v2_board_setup.md`.

**Interfaces — Produces:** the canonical label set every downstream agent and the Administrator reference by name: `stage: ∈ {prd, epic, ba, ux, tech, dev, test, security, blocked, done}`, `lane: ∈ {be, fe}`, `type: ∈ {epic, user-story}`, plus the `dropped` marker and `security-required` marker. Note `stage:blocked` is **new vs the plan** (loop-escalation target, fix #1) and `stage:backlog` is **removed** (fix #6).

- [ ] **Step 1:** Write the doc with: (a) prose explaining board = SSOT; (b) a copy-paste block of `gh label create` for every label above (one per line, with `--color`/`--description`); (c) the `gh project field-list`/`field-create` recipe to create the `Status` single-select (Todo/In Progress/Done) and mirror `stage`/`lane` as single-select fields; (d) an explicit warning: "agents NEVER create labels — if one is missing they fail loudly."
- [ ] **Step 2: Verify** the label list in the doc matches the §5 label set plus `stage:blocked`; grep the file for `backlog` returns only the "removed in V2" note.

---

## Task 2: Administrator — request schema

**Files:** Create `administrator/transition_request.schema.json`.

**Interfaces — Produces:** the JSON envelope every agent emits. Fields: `op` (enum: `register_epic`, `register_story`, `advance`, `set_lane`, `flag_security`, `gate_merge`, `epic_close_check`), `story_id`, `epic_id?`, `from?`, `to?`, `lane?`, `sensitive?` (bool), `requester` (the assignee — used for the single-driver check), `artifact_link?`, `pr_link?`, `summary?` (the body section text to sync), `idempotency_key` (string).

- [ ] **Step 1:** Write the JSON Schema (draft 2020-12) with the fields above, `op` as required, conditional `required` per op via `allOf`/`if`/`then`.
- [ ] **Step 2: Verify** `node -e "JSON.parse(require('fs').readFileSync('administrator/transition_request.schema.json'))"` exits 0.

---

## Task 3: Administrator — reference service

**Files:** Create `administrator/server.mjs`, `administrator/.env.example`, `administrator/README.md`.

**Interfaces — Consumes:** the schema from Task 2. **Produces:** HTTP `POST /transition` accepting one request envelope; the seven operations from §6, each implemented as a `gh` sequence. Health `GET /healthz`.

**Per-op behavior (concrete, encoding fixes #5 and #1):**
- `register_epic`: create epic issue → label `type:epic`,`stage:epic`,`service:<x>` → project item-add → Status=Todo → assignee.
- `register_story`: create sub-issue under epic → body with empty `## BA spec` / `## Tech design` sections → `type:user-story`,`stage:ba` (no lane) → project item-add → Status=Todo.
- `advance`: **read-before-write** — query the issue's current `stage:`; if already `to`, return `{status:"noop"}` (idempotent). Else flip label `from→to`, set Status, append `summary` to the matching body section, post a comment linking `artifact_link`/`pr_link`. **Loop guard:** if `to` ∈ {`dev` via a `verify→dev`/`security→dev` transition}, increment a `loop:<n>` counter comment; if `n > MAX_ROUNDS` (default 3) flip to `stage:blocked` instead and comment "escalated to human after N rounds."
- `set_lane`: flip `lane:` label.
- `flag_security`: add/remove `security-required`.
- `gate_merge`: call `gh pr checks <pr>` (or the configured check names from `docs/v2_ci_gates.md`); only return `{allowed:true}` when all required are green.
- `epic_close_check`: list sibling stories; if all `done`/`dropped`, close the epic issue + Status=Done.
- **Single-driver:** every mutating op refuses with 409 if `requester` ≠ current issue assignee.
- **Auth:** bearer `ADMIN_TOKEN` header on every request; the service holds `gh` auth in its own environment.

- [ ] **Step 1:** Write `.env.example` with `ADMIN_PORT=8787`, `GH_OWNER=`, `PROJECT_NUMBER=`, `ADMIN_TOKEN=`, `MAX_ROUNDS=3`.
- [ ] **Step 2:** Write `server.mjs` implementing the above with Node stdlib `http` + `child_process.execFile('gh', …)`; validate body against the schema (lightweight check on `op` + required fields); structured JSON responses `{status, detail}`.
- [ ] **Step 3:** Write `README.md`: how to run (`node server.mjs`), the operation table (mirrors §6), the request envelope, the loop-guard + single-driver + idempotency rules, and "this is the ONLY writer to GitHub."
- [ ] **Step 4: Verify** `node --check administrator/server.mjs` passes; start the server with a fake token and `curl localhost:8787/healthz` returns 200 (manual smoke; `gh` ops can't run without a real board).

---

## Task 4: CI gates doc

**Files:** Create `docs/v2_ci_gates.md`.

**Interfaces — Produces:** the named checks `gate_merge` requires green: `seam` (no cross-schema SQL/JOIN/FK), `tenancy` (every tenant-scoped query filtered), `audit-log` (status/money/permission writes logged), `token-swappability` (no raw hex/font in FE), `contract-conformance` (backend matches the typed contract), `tests`. Each row: what it checks, how (lint rule / script name), and **current status = advisory until the stack is picked** (fix #2).

- [ ] **Step 1:** Write the table + a note wiring each to `gate_merge`’s required-check list, and the rule that conformance stays advisory while Stack=TBD.
- [ ] **Step 2: Verify** every gate named in `administrator/server.mjs` `gate_merge` appears in this doc and vice-versa.

---

## Task 5: Story shard layout + templates

**Files:** Create `stories/README.md`, `stories/_template/{spec,ux,tech,test_plan,security,context_pack}.md`. Delete `work_in_progress/` and `output/` trees.

**Interfaces — Produces:** the stable per-story path `stories/us_<slug>/` and the artifact filenames every agent writes to. `context_pack.md` schema (fix #4): frontmatter `story_id`, `services`, `generated_by`, `source_sections` (list of `business_logic.md` §refs sliced in), then a body that is the pre-digested per-service slice.

- [ ] **Step 1:** Write `stories/README.md` documenting the shard model and listing the six artifact files + which agent owns each.
- [ ] **Step 2:** Write the six `_template` skeletons. `tech.md` includes the four Tech outputs (typed contract slot, schema, test charter, threat model). `context_pack.md` carries the schema above.
- [ ] **Step 3:** Delete the old state folders.

```bash
git rm -r work_in_progress output
```

- [ ] **Step 4: Verify** `ls stories/_template` shows six files; `work_in_progress` and `output` no longer exist.

---

## Task 6: UX scaffold

**Files:** Create `ux/app_map.md` (skeleton), `ux/batches/README.md`.

**Interfaces — Produces:** the durable app-level map sections (nav tree, screen catalog, journeys, route map, screen↔endpoint bindings) and the batch directory the UX Planner manages. `ux/batches/README.md` documents the batch file format: `ux/batches/batch_<n>.md` with frontmatter `status: open|synthesized`, `opened_at`, `stories_included`, then an accumulating flat-screen list.

- [ ] **Step 1:** Write both skeletons.
- [ ] **Step 2: Verify** `ux/app_map.md` contains the five section headers named above.

---

## Task 7: PRD agent + command

**Files:** Create `.claude/agents/prd.md`, `.claude/commands/sdlc-prd.md`, `context/prd.md` (skeleton).

**Interfaces — Consumes:** human interview. **Produces:** `context/prd.md`; seeds `context/project_idea.md` + a `business_logic.md` skeleton; **captures stack constraints** but does not decide the stack (fix #7); does **not** decompose services (§8.0 boundary). Emits nothing to the Administrator (epics are registered at curation).

- [ ] **Step 1:** Write `prd.md`: interactive/main-session, ✋ gate; fixed interview template (problem / users+roles / value / scope boundaries / success metrics / capabilities / constraints / **stack constraints**); challenges vague answers via `AskUserQuestion`; writes outputs; explicit "I do not invent services or pick the stack" boundary.
- [ ] **Step 2:** Write `sdlc-prd.md` command (mirrors `sdlc-ba.md` shape) dispatching `subagent_type: prd`.
- [ ] **Step 3:** Write `context/prd.md` skeleton with the interview sections as `<fill me in>` headers.
- [ ] **Step 4: Verify** `prd.md` frontmatter `tools:` excludes `gh`/Bash-to-`gh`; grep for "service_mapping" shows it is read-only / not authored here.

---

## Task 8: Build engine + Verify engine (the de-dup) + commands

**Files:** Create `.claude/agents/build_engine.md`, `.claude/agents/verify_engine.md`, `.claude/commands/sdlc-build.md`, `.claude/commands/sdlc-verify.md`. Delete `developer.md`, `tester.md`, `sdlc-dev.md`, `sdlc-test.md`.

**Interfaces — Consumes:** `stories/us_x/tech.md` (be: typed contract; fe: the **merged backend code**). **Produces:** code/tests/migrations on a branch + PR; a transition request to the Administrator (`advance` to `test`, then `set_lane`). Parameterized by the §7 table (contract source, write paths, branch, review lenses/skills, tooling, mechanical gates) keyed on `layer ∈ {be, fe}`.

- [ ] **Step 1:** Write `build_engine.md` as one prompt parameterized on `$LAYER`, embedding the §7 parameter table; carries the V1 developer's TDD discipline + REQUIRED SUB-SKILLs (`writing-audit-logs`, `scoping-tenant-queries` for be; a11y/i18n/token-swappability lenses for fe); **no `gh`** — it emits a transition request; hard stops become `design→upstream` transition requests (fix: loop-guarded).
- [ ] **Step 2:** Write `verify_engine.md` parameterized on `$LAYER`: builds the coverage matrix from the Tech **test charter**, fills gaps (`designing-test-cases`, `writing-concurrency-tests`, `eliminating-flaky-tests`), runs the suite, categorizes failures, and on green emits `gate_merge` + merge; never edits product code; `verify→dev` is a transition request carrying the **loop counter** (fix #1).
- [ ] **Step 3:** Write `sdlc-build.md` / `sdlc-verify.md` commands taking `<story_id> <layer>`; serial order BE→FE documented.
- [ ] **Step 4:** Delete the four V1 files.

```bash
git rm .claude/agents/developer.md .claude/agents/tester.md .claude/commands/sdlc-dev.md .claude/commands/sdlc-test.md
```

- [ ] **Step 5: Verify** neither engine file contains `gh ` or `git push`; both contain `$LAYER` and a transition-request block.

---

## Task 9: UX Planner agent + command

**Files:** Create `.claude/agents/ux_planner.md`, `.claude/commands/sdlc-ux.md`.

**Interfaces — Consumes:** accumulated flat screens from BA specs. **Produces:** updates `ux/app_map.md` + per-story `stories/us_x/ux.md`; emits `advance(story, ux→tech)` to the Administrator. **Batch lifecycle (owner decision):** on invoke, scan `ux/batches/` for a `status: open` batch; **if none, create `batch_<n>.md`**; append the invoking story's flat screens; when the owner triggers synthesis (or the batch crosses a size threshold), re-synthesize the whole accumulated set into `app_map.md` and mark the batch `synthesized`.

- [ ] **Step 1:** Write `ux_planner.md`: interactive/main-session ✋; the batch lifecycle above; per-story "fits existing app_map?" quick pass as the gate (fix #3); re-synthesis pass; references `docs/frontend_ux_batches.md` rationale (create a one-paragraph stub if absent).
- [ ] **Step 2:** Write `sdlc-ux.md` command.
- [ ] **Step 3: Verify** the agent file contains both "create" (batch-if-none) and "re-synthes" language; no `gh`.

---

## Task 10: Security agent + command

**Files:** Create `.claude/agents/security.md`, `.claude/commands/sdlc-security.md`.

**Interfaces — Consumes:** the Tech threat model (only when `security-required`) + built code. **Produces:** `stories/us_x/security.md` findings; on confirmed finding emits `security→dev` transition (loop-guarded, fix #1), blocking merge; re-verifies after fix. Authorized testing of **our own app only**; never fixes code; never touches non-sensitive stories.

- [ ] **Step 1:** Write `security.md`: ⚙ autonomous, risk-triggered; scope list (auth/money/PII/tenancy/upload/admin); finding-confirmation bar (only *confirmed* findings block) to avoid false-positive deadlock; loop-guard escalation to `stage:blocked` after MAX_ROUNDS.
- [ ] **Step 2:** Write `sdlc-security.md` command.
- [ ] **Step 3: Verify** file states the authorized-scope boundary and the "never fixes code" rule; no `gh`.

---

## Task 11: Strip gh from Epic Curator

**Files:** Modify `.claude/agents/epic-curator.md`, `.claude/commands/sdlc-epic.md`.

**Interfaces — Produces:** epic files + proposed stories at `stories/`/board; replaces Phase 5C (`gh`) with `register_epic` + `register_story` **transition requests** to the Administrator.

- [ ] **Step 1:** Replace the entire Phase 5C `gh` block with: build the transition-request payloads (one `register_epic`, one `register_story` per proposed story) and POST them to the Administrator; keep the `AskUserQuestion` approval gate before sending; keep failure handling but reframed around the service response.
- [ ] **Step 2:** Update service-doc append paths if needed (unchanged) and the summary block.
- [ ] **Step 3:** Update `sdlc-epic.md` to mention the Administrator handoff.
- [ ] **Step 4: Verify** `grep -c 'gh ' .claude/agents/epic-curator.md` returns 0; "Administrator" and "transition request" appear.

---

## Task 12: Strip gh from BA + add flat-screen list

**Files:** Modify `.claude/agents/business-analyst.md`, `.claude/commands/sdlc-ba.md`.

**Interfaces — Consumes:** a story. **Produces:** `stories/us_x/spec.md` (was `work_in_progress/user_stories/`), **plus a flat-screen list** (feedstock for UX, §8.2). Replaces Picker A steps 4–6 + Picker B (`gh`/`git push`) with a single `advance(story, ba→ux)` transition request; the file-`mv` step is deleted (no folder state).

- [ ] **Step 1:** Repoint all output paths to `stories/us_<slug>/spec.md`; delete the `mv … output/` step.
- [ ] **Step 2:** Add a `## Flat screens` output section to the spec format + a coverage-checklist row "11 | Flat screens | the raw screens this story implies."
- [ ] **Step 3:** Replace the handoff pickers with: one approval `AskUserQuestion`, then emit `advance(ba→ux)` to the Administrator (the Administrator does the issue/board work + epic-close-check). Keep `business_logic.md` review pass + service-doc append unchanged.
- [ ] **Step 4:** Update `sdlc-ba.md`.
- [ ] **Step 5: Verify** `grep -c 'gh ' .claude/agents/business-analyst.md` = 0; "Flat screens" present; output path is `stories/`.

---

## Task 13: Strip gh from Tech + add contract/charter/threat-model

**Files:** Modify `.claude/agents/tech-architect.md`, `.claude/commands/sdlc-tech.md`.

**Interfaces — Consumes:** `stories/us_x/spec.md` + `ux.md`. **Produces:** `stories/us_x/tech.md` with the **four outputs** (typed-contract slot, schema/migrations, **test charter**, **threat model** with sensitivity flag) + `context_pack.md` (fix #4 producer step). Emits `advance(tech→dev)` + `flag_security(sensitive?)` to the Administrator. Last human gate.

- [ ] **Step 1:** Repoint inputs to `stories/`; add the four output sections to the tech-story format, with the typed-contract as a **pluggable slot** (fix #2): "emit the contract in the stack's chosen format; if Stack=TBD, emit a language-neutral interface table and mark conformance advisory."
- [ ] **Step 2:** Add a "Generate context pack" sub-step writing `stories/us_x/context_pack.md` per the schema; add a coverage-checklist row for the threat model.
- [ ] **Step 3:** Replace handoff pickers with one approval `AskUserQuestion` → emit `advance(tech→dev)` + `flag_security`. Keep the `verdict` gating (`needs_spec_revision` etc.) but route the contradiction as a `design→upstream` transition.
- [ ] **Step 4:** Update `sdlc-tech.md`.
- [ ] **Step 5: Verify** `grep -c 'gh ' .claude/agents/tech-architect.md` = 0; "test charter", "threat model", "context_pack" present.

---

## Task 14: Rewrite /sdlc-status against the board

**Files:** Modify `.claude/commands/sdlc-status.md`.

**Interfaces — Consumes:** the board (via the Administrator or read-only `gh`); replaces folder-counting with board queries grouped by `stage:`/`lane:`.

- [ ] **Step 1:** Rewrite to query the project board (read-only `gh project item-list`/`issue list`) and render a stage×lane dashboard; note it reads state, never writes.
- [ ] **Step 2: Verify** the command no longer references `work_in_progress`/`output` folder counts.

---

## Task 15: Rewrite CLAUDE.md to V2

**Files:** Modify `CLAUDE.md`.

**Interfaces — Produces:** the conventions every agent loads. Replace: the five-stage diagram → nine-stage roster; the file-movement state machine → **board = SSOT** + `stories/` shard model; the "GitHub issue ownership" section → **Administrator is the only writer**; the ground rules (add loop-guard, single-driver, read-before-write); the "Where things live" table; behavior-change notes (fix #6). Keep: append-only service-doc discipline, naming conventions, Stack=TBD bootstrap, frontmatter `status:` values (trimmed).

- [ ] **Step 1:** Rewrite section-by-section per above; update the "How to use" command list to the V2 commands; update the directory table to the new layout.
- [ ] **Step 2: Verify** `grep -c 'work_in_progress\|output/' CLAUDE.md` returns only historical/"removed" mentions; "Administrator", "board", "transition request" present; roster lists all nine agents.

---

## Task 16: Rewrite README + record decisions

**Files:** Modify `README.md`, `v2_sdlc_plan.md`; optionally retire `docs/sdlc-template-design.md`.

- [ ] **Step 1:** Rewrite `README.md` command table + roster to V2.
- [ ] **Step 2:** Append `## §15 — Resolutions (post-review)` to `v2_sdlc_plan.md` recording the three owner decisions + the seven robustness fixes, each with one-line rationale, and mark §14 items 3/5 (Administrator runtime) and the UX-grain fork as **settled**.
- [ ] **Step 3:** Update `docs/sdlc-template-design.md` provenance note to say it describes V1 (superseded by V2).
- [ ] **Step 4: Verify** README roster matches `CLAUDE.md`; `v2_sdlc_plan.md` contains `## §15`.

---

## Task 17: End-to-end consistency sweep + commit

**Files:** none new.

- [ ] **Step 1:** Grep the whole tree for stragglers: `grep -rn 'work_in_progress\|output/user_stories\|sdlc-dev\|sdlc-test' .claude context CLAUDE.md README.md` — every hit must be intentional (historical note) or fixed.
- [ ] **Step 2:** Confirm no agent except the Administrator references `gh`: `grep -rln 'gh ' .claude/agents` should list nothing.
- [ ] **Step 3:** Confirm every command maps to an existing agent and vice-versa.
- [ ] **Step 4:** Commit the V2 template.

```bash
git add -A
git commit -m "feat: migrate SDLC template to V2 (board SSOT + Administrator + de-duped engine + PRD/UX/Security)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

- [ ] **Step 5: Verify** `git status` clean; re-run the Task 17 greps — all clean.

---

## Self-review notes

- **Spec coverage:** every §3 roster agent has a task (PRD=7, build/verify=8, UX=9, Security=10, Administrator=2–3, curator/BA/Tech rewrites=11–13). §5 board model=1. §6 Administrator ops=3. §7 engine params=8. §10 layout=5–6. §11 ordering preserved (board+Administrator first). §9 loops=fix #1 in 3/8/10.
- **Open items deferred (not blocking the template):** §14.1 contract format default and §14.3 security tooling are left as a **pluggable slot** + a documented choice-point at stack-pick time — flagged in Tasks 4/13, not hardcoded, because Stack=TBD.
- **No code-with-tests here except the Administrator service**; its "test" is `node --check` + a health-endpoint smoke, since real `gh` ops need a live board.
