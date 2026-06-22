# SDLC Pipeline Updates — Design

**Date:** 2026-06-22
**Status:** approved (design); pending implementation
**Branch:** `feat/sdlc-pipeline-updates`

## Summary

Four independent changes to the V2 nine-agent SDLC pipeline:

1. **`/sdlc-init` persists the repo** into Administrator config (closes the `GH_REPO` gap).
2. **Real GitHub sub-issue nesting** — epics become parent issues, stories become native sub-issues (replaces a fake comment).
3. **PRD auto-creates raw stories** for the Epic Curator (auto-draft + confirm gate).
4. **Stack chosen after BA** via a new global run-once `/sdlc-stack` step (relocated out of the first `/sdlc-ba` story).

Decisions confirmed with the user:
- Stack step = **global run-once gate** (like `/sdlc-prd`), no per-story `stage:stack` board label.
- Stack gating = **advisory placement + existing hard abort at build** (no blocking added to the BA handoff).
- PRD → raw = **auto-draft + confirm gate**.
- Admin config = **persist repo only; keep runtime discovery** of board field IDs.

---

## Change 1 — `/sdlc-init` persists the repo into Administrator config

### Problem
`administrator/server.mjs:185` reads `process.env.GH_REPO`, but:
- `administrator/.env.example` never defines `GH_REPO`.
- `/sdlc-init` collects the repo (`owner/repo` or bare name) then drops it — only `GH_OWNER`, `PROJECT_NUMBER`, `ADMIN_TOKEN` are written.

Result: the service falls back to `gh repo view` against whatever directory it runs in (fragile).

### Design (config + docs only — no server logic change)
- **`administrator/.env.example`** — add `GH_REPO=` with a comment: *repository name only, no owner prefix* (it is interpolated as `${GH_OWNER}/${repoName()}`).
- **`.claude/agents/init.md`** — Step 2 (Write `.env`) sets `GH_REPO` from the collected repo, **stripping any `owner/` prefix**. The confirmation gate and done-summary both mention `GH_REPO`.
- **`administrator/README.md`** — add `GH_REPO` to the env-var documentation.
- Board field IDs (project node id, Status/Stage/Lane field + option ids) stay discovered lazily at runtime and cached in-process (`getProjectMeta()`); self-heals if the board changes. No change.

### Verification
- `.env.example` contains `GH_REPO`.
- init.md Step 2 / confirmation gate / summary all reference `GH_REPO` and the prefix-strip rule.

---

## Change 2 — Real GitHub sub-issue nesting

### Problem
`opRegisterStory` (`administrator/server.mjs:489-498`) fakes nesting by posting a comment `"Sub-story registered: …"` on the epic. No native parent/child link exists.

### Design (`administrator/server.mjs`)
GitHub native sub-issues require the GraphQL `addSubIssue` mutation, which takes **node ids** (e.g. `I_kw…`), not issue numbers.

- **New helper `getIssueNode(ref)`** — `gh issue view <ref> --repo <owner>/<repo> --json id,number`; returns `{id, number}` or `null`. (`ref` may be an issue number or URL.)
- **New helper `linkSubIssue(parentNodeId, childNodeId)`** — runs:
  ```
  gh api graphql -f query='mutation($p:ID!,$c:ID!){addSubIssue(input:{issueId:$p,subIssueId:$c}){subIssue{number}}}' -f p=<parent> -f c=<child>
  ```
  Returns the `gh()` result `{ok, stdout, stderr}`.
- **In `opRegisterStory`**, after the story issue + project item are created:
  1. `findEpicIssue(epic_id)` → epic issue (has `.number`).
  2. `getIssueNode(epicIssue.number)` → parent node id.
  3. `getIssueNode(issueUrl)` → child node id.
  4. If both ids present, `linkSubIssue(parent, child)`. On `ok` → `nested = true`.
  5. **Graceful fallback:** if the link fails or ids are missing, post the existing comment-link (`Sub-story registered: …`) and `console.warn`; `nested = false`.
  6. Return `{ status: 'created', issue_url, nested }`.
- **No regression to `epic_close_check`** — it finds siblings via `--search <epic_id>` against `type:user-story` issues whose bodies carry `Parent epic: <epic_id>`; that body line is unchanged.
- **`administrator/README.md`** — document real nesting and the new `nested` field in the `register_story` response.

### Notes / constraints
- Parent and child are created in the same repo (`${GH_OWNER}/${repoName()}`), satisfying the same-repo requirement for sub-issues.
- `addSubIssue` is GA in the public GraphQL schema; we attempt it directly and degrade gracefully rather than gating on a `gh` version check.

### Verification
- `node --check administrator/server.mjs` passes.
- Logic review: helpers exist; `opRegisterStory` resolves both node ids, links, falls back on failure, returns `nested`.

---

## Change 3 — PRD auto-creates raw stories (auto-draft + confirm gate)

### Problem / conflict to fix
PRD boundary #3 currently says it *does not touch* `backlog/`. We carve out a single allowed seed file, mirroring how PRD already seeds `context/`.

### Design (`.claude/agents/prd.md`)
- **New 4th output artifact: `backlog/raw/from_prd.md`** — draft `As a <role>, I want <capability>, so that <benefit>` stories derived from **Section 6 — High-level capabilities**, grouped under one heading per capability, using the exact role/capability names agreed during the interview.
- **Amend boundary #3** to permit writing `backlog/raw/from_prd.md` only (everything else in `backlog/`, `stories/`, `ux/`, and the board remains off-limits).
- **Extend the ✋ approval gate** with a **"Revise raw stories"** option so the human edits/approves the generated set before handoff. The gate's summary lists the raw-story count.
- **Done-message next step** → **"Run `/sdlc-epic all` to curate the raw stories just generated into epics."** (drops the old "spec the stack-selection story directly" hint).
- **`.claude/commands/sdlc-prd.md`** — add `backlog/raw/from_prd.md` to the step-4 artifact list; update the stack Note to reference `/sdlc-stack` (Change 4).

### Verification
- prd.md lists `backlog/raw/from_prd.md` as an output, boundary #3 carves it out, approval gate has a revise-raw-stories path, done-message points to `/sdlc-epic all`.
- sdlc-prd.md mentions the new artifact.

---

## Change 4 — Stack chosen after BA, via global run-once `/sdlc-stack`

### Pipeline shape
```
PRD → Epic → BA → [STACK] → UX → Tech → build...
                    ↑
        /sdlc-stack (run once, global, writes CLAUDE.md Stack section)
```
Global run-once gate — **no per-story `stage:stack` label**; board vocabulary and the Administrator stay untouched.

### New files
- **`.claude/commands/sdlc-stack.md`** — slash command; invokes the `stack-picker` subagent.
- **`.claude/agents/stack-picker.md`** —
  - Frontmatter: `name: stack-picker`, `model: opus`, tools `Read, Write, Edit, Glob, Grep, AskUserQuestion`. **No `gh`** (pure, like PRD).
  - Required reading: `context/prd.md` (esp. **Section 8 — Stack constraints**), `context/business_logic.md`, `context/service_mapping.md` (if present), `CLAUDE.md` (Stack section).
  - **Run-once guard:** if `CLAUDE.md`'s Stack section is already filled (not `TBD`), ask revise / abort.
  - **Interview** via `decide` pickers honoring PRD stack constraints: backend language/framework, frontend framework, database, **test command**, **DB setup command**, infra/hosting, third-party services. Challenge vague answers; state a recommendation alongside each picker.
  - **Output:** rewrite `CLAUDE.md`'s `## Stack` section to a fixed format the build/verify/security/tech agents already consume — must include languages/frameworks, the **test command**, the **DB setup command**, tooling, and a short Decisions log. Leaves the literal `TBD` only if the human aborts.
  - **No `gh`, no Administrator transitions, no board mutations.**
  - Done-message: continue the first story through `/sdlc-ux` and `/sdlc-tech`; build/verify now run because the stack is set.

### Edits to existing files (relocate stack out of `/sdlc-ba`)
- **`CLAUDE.md`**
  - Pipeline diagram (top): insert `✋ Stack` between BA and UX Planner.
  - Title/intro "nine-agent" → "ten-agent"; add a roster row for the Stack picker (positioned between BA and UX); renumber the roster cleanly.
  - *How to use*: add a "Stack — pick once after first BA" subsection between Stage 2 (BA) and Stage 3 (UX).
  - `## Stack` section + instantiation step 6: rewrite to point at `/sdlc-stack` (run once, after first story clears BA). **Keep the literal `TBD`** as the placeholder so build/verify's TBD-detection still fires until `/sdlc-stack` fills it.
  - *Where things live*: fix the now-stale agent-file count (currently "8", actually 9 incl. `init`; →10 with `stack-picker`) and command count (currently "9", actually 10 incl. `sdlc-init`; →11 with `sdlc-stack`).
- **`.claude/agents/business-analyst.md`** — done-message becomes conditional: if `CLAUDE.md` Stack is `TBD`, prompt the human to run `/sdlc-stack` once (UX can proceed in parallel). BA already reads `CLAUDE.md`.
- **`.claude/agents/prd.md`** — replace the "stack decision happens in the first `/sdlc-ba` story" wording (boundary #2, Section 8 reminder) with the `/sdlc-stack` step.
- **`.claude/agents/init.md`** — boundary #2 and the done remaining-steps: replace "first stack-pick story through `/sdlc-ba`" with "run `/sdlc-stack` once, after your first story clears BA".
- **`.claude/agents/tech-architect.md`** — stack-TBD next-step hints (≈ lines 471-472) name `/sdlc-stack`.
- **`.claude/agents/build-engine.md`** (line 58), **`verify-engine.md`** (line 62), **`security.md`** (line 71) — stack-TBD abort messages name `/sdlc-stack` instead of `/sdlc-ba 'pick the product stack'`.

### Gating
Advisory placement + the existing hard abort at build (build/verify/security already stop when `CLAUDE.md` Stack is `TBD`). No blocking dependency added to the BA→UX handoff.

### Docs sweep
Grep `README.md`, `USAGE-MANUAL-README.md`, and `docs/*.md` for: old "stack via first `/sdlc-ba`" framing, the fake sub-issue comment, and PRD-output descriptions. Update **operator-facing** docs (README, USAGE-MANUAL-README) to match the new pipeline. `docs/v2_board_setup.md` needs **no stage edits** (board vocabulary unchanged). Treat pure historical design snapshots conservatively — update only where they describe current behavior.

### Verification
- New `sdlc-stack.md` command + `stack-picker.md` agent exist with correct frontmatter.
- `CLAUDE.md` diagram, roster, How-to-use, Stack section, and counts updated.
- No remaining `/sdlc-ba 'pick the product stack'` references in agents/commands (grep clean).
- `CLAUDE.md` still contains the literal `TBD` in the Stack section (so build/verify detection holds).

---

## Cross-cutting verification
- `node --check administrator/server.mjs`.
- `grep -rn "pick the product stack\|stack-selection story\|first /sdlc-ba" .claude/ CLAUDE.md README.md USAGE-MANUAL-README.md` returns only intended/historical hits.
- No new npm dependencies (Administrator stays Node-stdlib-only).
- No board-vocabulary changes (no `stage:stack`); `docs/v2_board_setup.md` stage tables untouched.

## Out of scope
- Switching `epic_close_check` to query sub-issues via GraphQL (search-by-body still works; no regression).
- Pre-resolving/caching board field IDs into `.env` (explicitly declined — runtime discovery kept).
- Any `stage:stack` board label or Stage-field option.
- Authoring real domain/stack content (that's the human + `/sdlc-stack` at runtime).
