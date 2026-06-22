# SDLC Pipeline Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land four independent changes to the V2 SDLC pipeline — `/sdlc-init` persists the repo into Administrator config; epics nest stories as native GitHub sub-issues; the PRD agent auto-creates raw stories; and stack selection moves to a new global run-once `/sdlc-stack` step after BA.

**Architecture:** This repo is predominantly markdown *agent/command prompt* files plus one Node-stdlib HTTP service (`administrator/server.mjs`) with no test suite. So "tests" here are `node --check` (for JS) and `grep`/read assertions (for prompt + doc edits). Changes are independent; tasks are ordered to avoid two tasks editing the same file's same region.

**Tech Stack:** Node 20 stdlib only (no npm deps) for the Administrator; markdown for agents/commands/docs; GitHub CLI (`gh`) + GraphQL `addSubIssue` for sub-issue linkage.

## Global Constraints

- **No new npm dependencies.** The Administrator stays Node-stdlib-only (`node:http`, `node:child_process`).
- **No board-vocabulary changes.** No `stage:stack` label or Stage-field option; `docs/v2_board_setup.md` stage tables stay untouched.
- **Keep the literal `TBD`** in `CLAUDE.md`'s `## Stack` section until `/sdlc-stack` fills it — build/verify/security detect "stack not set" by that token.
- **`GH_REPO` is the repo name only**, no owner prefix; interpolated as `${GH_OWNER}/${GH_REPO}`.
- **Every commit message** ends with the trailer:
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
- Work happens on branch `feat/sdlc-pipeline-updates` (already created).

## File structure

- **Create:** `.claude/commands/sdlc-stack.md`, `.claude/agents/stack-picker.md`
- **Modify:** `administrator/.env.example`, `administrator/README.md`, `administrator/server.mjs`, `.claude/agents/init.md`, `.claude/agents/prd.md`, `.claude/commands/sdlc-prd.md`, `.claude/agents/business-analyst.md`, `.claude/agents/tech-architect.md`, `.claude/agents/build-engine.md`, `.claude/agents/verify-engine.md`, `.claude/agents/security.md`, `CLAUDE.md`, `README.md`, `USAGE-MANUAL-README.md`

**Shared-file notes (ordering matters):**
- `administrator/README.md` — Task 1 edits the config table + impl-notes; Task 2 edits the operation table + limitations. Different sections.
- `.claude/agents/init.md` — Task 1 edits Step 2 / confirmation / summary (GH_REPO); Task 6 edits boundary #2 / remaining-steps (stack wording). Different sections.
- `.claude/agents/prd.md` — **all** prd.md edits (raw stories + stack wording + done-message) are in Task 3; Task 6 does not touch prd.md.

---

### Task 1: `/sdlc-init` persists the repo (Change 1)

**Files:**
- Modify: `administrator/.env.example`
- Modify: `.claude/agents/init.md`
- Modify: `administrator/README.md` (config table + impl-notes only)

**Interfaces:**
- Produces: env var `GH_REPO` (repo name only) consumed by `server.mjs`'s existing `repoName()` (`process.env.GH_REPO`, line 185) — no server code change.

- [ ] **Step 1: Add `GH_REPO` to `.env.example`**

In `administrator/.env.example`, insert after the `GH_OWNER=` block (before the `PROJECT_NUMBER` block):

```
# GitHub repository name ONLY — no owner prefix (e.g. "cargo-platform", not "acme-co/cargo-platform").
# The Administrator interpolates this as ${GH_OWNER}/${GH_REPO}. If unset, it falls back to `gh repo view`.
GH_REPO=
```

- [ ] **Step 2: Update `init.md` Step 2 (write `.env`)**

Replace this bullet:

```
- Start from `administrator/.env.example`; set `GH_OWNER`, `PROJECT_NUMBER`, `ADMIN_TOKEN`, keep `ADMIN_PORT` and `MAX_ROUNDS` at their defaults unless the human asked otherwise.
```

with:

```
- Start from `administrator/.env.example`; set `GH_OWNER`, `GH_REPO`, `PROJECT_NUMBER`, `ADMIN_TOKEN`, keep `ADMIN_PORT` and `MAX_ROUNDS` at their defaults unless the human asked otherwise.
- **`GH_REPO` is the repository name only** — strip any `owner/` prefix from the value the human gave (e.g. `acme-co/cargo-platform` → `cargo-platform`). The Administrator interpolates it as `${GH_OWNER}/${GH_REPO}`.
```

- [ ] **Step 3: Update `init.md` confirmation gate + summary**

Replace the confirmation-gate bullet:

```
> 2. Write `administrator/.env` with `GH_OWNER=<owner>`, `PROJECT_NUMBER=<N>`, a freshly generated `ADMIN_TOKEN`, and the defaults.
```

with:

```
> 2. Write `administrator/.env` with `GH_OWNER=<owner>`, `GH_REPO=<repo>`, `PROJECT_NUMBER=<N>`, a freshly generated `ADMIN_TOKEN`, and the defaults.
```

And replace the summary bullet:

```
- `administrator/.env` written (GH_OWNER, PROJECT_NUMBER, ADMIN_TOKEN generated) / skipped
```

with:

```
- `administrator/.env` written (GH_OWNER, GH_REPO, PROJECT_NUMBER, ADMIN_TOKEN generated) / skipped
```

- [ ] **Step 4: Update `administrator/README.md` config table + impl-notes**

In the Configuration table, insert a row after the `GH_OWNER` row:

```
| `GH_REPO` | _(recommended)_ | Repository name **only**, no owner prefix (e.g. `cargo-platform`). Interpolated as `${GH_OWNER}/${GH_REPO}`. If unset, the service resolves it once via `gh repo view`. |
```

Replace the impl-notes line:

```
- The repo name is resolved once via `gh repo view` and cached.
```

with:

```
- The repo name comes from `GH_REPO` if set; otherwise it is resolved once via `gh repo view` and cached.
```

- [ ] **Step 5: Verify**

Run:
```bash
grep -n "GH_REPO" administrator/.env.example .claude/agents/init.md administrator/README.md
```
Expected: matches in all three files — `.env.example` (1), init.md (≥3: Step 2, confirmation, summary), README.md (config row + impl-notes).

- [ ] **Step 6: Commit**

```bash
git add administrator/.env.example .claude/agents/init.md administrator/README.md
git commit -m "feat(init): persist GH_REPO into Administrator .env config

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: Real GitHub sub-issue nesting (Change 2)

**Files:**
- Modify: `administrator/server.mjs` (add helpers; rewrite `opRegisterStory` tail)
- Modify: `administrator/README.md` (operation table + known-limitations #2 only)

**Interfaces:**
- Produces: helpers `getIssueNode(ref) → {id, number}|null` and `linkSubIssue(parentNodeId, childNodeId) → ghResult`. `opRegisterStory` now returns `{ status:'created', issue_url, nested:boolean }`.
- Consumes: existing `gh()`, `ensureRepoName()`, `repoName()`, `findEpicIssue()`, `parseJSON()`.

- [ ] **Step 1: Add the two helpers**

In `administrator/server.mjs`, immediately after the `findStoryIssue` function (ends ~line 285, before `readLoopCounter`), add:

```javascript
/**
 * Resolve an issue's GraphQL node id (e.g. "I_kw…") by issue number or URL.
 * The addSubIssue mutation needs node ids, not issue numbers.
 * Returns { id, number } or null.
 */
async function getIssueNode(ref) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'view', String(ref),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--json', 'id,number',
  );
  if (!r.ok) return null;
  return parseJSON(r.stdout);
}

/**
 * Link a child issue as a native GitHub sub-issue of a parent, via GraphQL.
 * Both arguments are GraphQL node ids. Returns the gh() result { ok, stdout, stderr }.
 */
async function linkSubIssue(parentNodeId, childNodeId) {
  return await gh(
    'api', 'graphql',
    '-f', 'query=mutation($p:ID!,$c:ID!){addSubIssue(input:{issueId:$p,subIssueId:$c}){subIssue{number}}}',
    '-f', `p=${parentNodeId}`,
    '-f', `c=${childNodeId}`,
  );
}
```

- [ ] **Step 2: Rewrite the `opRegisterStory` tail**

In `opRegisterStory`, replace this block (the project-add through return, ~lines 485-500):

```javascript
  const issueUrl = r.stdout.trim();
  const itemId = await projectItemAdd(issueUrl);
  if (itemId) await setProjectStatus(itemId, 'todo');

  // Attempt to create sub-issue relationship (best-effort — not all gh versions support this)
  const epicIssue = await findEpicIssue(epic_id);
  if (epicIssue) {
    // gh sub-issue add is only available in some versions; attempt silently
    await gh(
      'issue', 'comment', String(epicIssue.number),
      '--repo', `${GH_OWNER}/${repoName()}`,
      '--body', `Sub-story registered: ${issueUrl} (${story_id})`,
    );
  }

  return { status: 'created', issue_url: issueUrl };
```

with:

```javascript
  const issueUrl = r.stdout.trim();
  const itemId = await projectItemAdd(issueUrl);
  if (itemId) await setProjectStatus(itemId, 'todo');

  // Nest the story as a native GitHub sub-issue of its parent epic.
  // addSubIssue needs GraphQL node ids (not issue numbers) for both parent and child.
  let nested = false;
  const epicIssue = await findEpicIssue(epic_id);
  if (epicIssue) {
    const parentNode = await getIssueNode(epicIssue.number);
    const childNode  = await getIssueNode(issueUrl);
    if (parentNode?.id && childNode?.id) {
      const linkR = await linkSubIssue(parentNode.id, childNode.id);
      if (linkR.ok) nested = true;
      else console.warn(`[administrator] addSubIssue failed for ${story_id}: ${linkR.stderr}`);
    }
    if (!nested) {
      // Graceful fallback: record the relationship via a comment so it is not lost.
      await gh(
        'issue', 'comment', String(epicIssue.number),
        '--repo', `${GH_OWNER}/${repoName()}`,
        '--body', `Sub-story registered: ${issueUrl} (${story_id})`,
      );
    }
  }

  return { status: 'created', issue_url: issueUrl, nested };
```

- [ ] **Step 3: Verify the JS parses**

Run:
```bash
node --check administrator/server.mjs && echo "OK: parses"
```
Expected: `OK: parses` (no syntax errors).

- [ ] **Step 4: Verify the logic shape**

Run:
```bash
grep -n "getIssueNode\|linkSubIssue\|nested" administrator/server.mjs
```
Expected: `getIssueNode` defined + called twice; `linkSubIssue` defined + called once; `nested` declared, set, returned.

- [ ] **Step 5: Update `administrator/README.md`**

Replace the `register_story` operation-table row:

```
| `register_story` | `story_id`, `epic_id`, `requester` | Creates a sub-issue with labels `type:user-story`, `stage:ba` (no lane); body seeded with `## BA spec` and `## Tech design` sections; adds to project board; Status=Todo; assigns `@me`. Posts a link comment on the parent epic. |
```

with:

```
| `register_story` | `story_id`, `epic_id`, `requester` | Creates a user-story issue with labels `type:user-story`, `stage:ba` (no lane); body seeded with `## BA spec` and `## Tech design` sections; adds to project board; Status=Todo; assigns `@me`. **Links it as a native GitHub sub-issue of the parent epic** (GraphQL `addSubIssue`); falls back to a link comment if the API call fails. Response includes `nested: true\|false`. |
```

Replace known-limitations item 2:

```
2. **Sub-issue parent/child linkage is emulated via a comment, not GitHub's native sub-issue API.** When `register_story` is called, the service posts a plain comment on the parent epic issue (`Sub-story registered: <url>`) rather than using the GitHub sub-issue relationship (available only on certain plan levels and `gh` versions). The native sub-issue UI in GitHub will not show these as children of the epic.
```

with:

```
2. **Sub-issue linkage uses GitHub's native sub-issue API, with a comment fallback.** When `register_story` is called, the service links the story as a native sub-issue of the parent epic via the GraphQL `addSubIssue` mutation, so GitHub shows it as a child of the epic. If that call fails (older `gh`, or the API is unavailable on the plan), it falls back to a plain comment on the epic (`Sub-story registered: <url>`) and sets `nested: false` in the response. `epic_close_check` finds siblings by searching story bodies for `Parent epic: <epic_id>`, so it works regardless of which path was taken.
```

- [ ] **Step 6: Commit**

```bash
git add administrator/server.mjs administrator/README.md
git commit -m "feat(administrator): nest stories as native GitHub sub-issues of their epic

Replaces the comment-only emulation with a GraphQL addSubIssue link,
falling back to the comment on failure. register_story now returns nested.

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: PRD auto-creates raw stories + relocates stack wording (Change 3 + prd.md part of Change 4)

**Files:**
- Modify: `.claude/agents/prd.md`
- Modify: `.claude/commands/sdlc-prd.md`

**Interfaces:**
- Produces: PRD now writes `backlog/raw/from_prd.md`; the Epic Curator (`/sdlc-epic all`) consumes it via its existing `backlog/raw/*.md` glob.

- [ ] **Step 1: Carve `backlog/raw/from_prd.md` out of boundary #3**

In `.claude/agents/prd.md`, replace boundary #3:

```
3. **Does not touch the per-story pipeline.** `stories/`, `backlog/`, `ux/`, and the GitHub board belong to the per-feature pipeline. This is a project-inception step that populates `context/` only.
```

with:

```
3. **Touches the per-story pipeline only to seed raw stories.** `stories/`, `ux/`, and the GitHub board belong to the per-feature pipeline and are off-limits. The one exception: you write `backlog/raw/from_prd.md` — draft user stories for the Epic Curator (see Output artifacts). You write no other file under `backlog/`. Otherwise this is a project-inception step that populates `context/`.
```

- [ ] **Step 2: Add the 4th output artifact**

In `.claude/agents/prd.md`, after the `### 3. context/business_logic.md` subsection (ends just before `## ✋ Human approval gate`), insert:

```markdown
### 4. `backlog/raw/from_prd.md`

Auto-draft the first raw user stories so the Epic Curator (`/sdlc-epic`) has input. Derive them from **Section 6 — High-level capabilities**: for each capability, write 1–3 `As a <role>, I want <capability>, so that <benefit>` lines, using the exact role and capability names agreed during the interview. Group them under one `##` heading per capability.

Structure:

```markdown
# Raw stories — seeded from the PRD

> Auto-drafted by the PRD agent from the High-level capabilities section.
> Curate with `/sdlc-epic all`. Edit freely before curating.

## <Capability 1 name>
- As a <role>, I want <capability>, so that <benefit>.
- As a <role>, I want <capability>, so that <benefit>.

## <Capability 2 name>
- As a <role>, I want <capability>, so that <benefit>.
```

Use `Write`. If `backlog/raw/from_prd.md` already exists, fold its review into the approval gate (overwrite on approval).
```

- [ ] **Step 3: Extend the approval gate with a "Revise raw stories" path**

In `.claude/agents/prd.md`, the `## ✋ Human approval gate` section, replace the gate's question + options block:

```
> **Question:** "PRD is written. Here's what was produced:
>
> - `context/prd.md` — structured PRD with <N> capabilities, <M> decisions logged
> - `context/project_idea.md` — seeded with vision and positioning
> - `context/business_logic.md` — skeleton with §1–§3 filled, <K> phase headers named
>
> Approve and proceed, or revise a section?"
>
> **Options:**
> - `Approve — artifacts are correct, move to handoff`
> - `Revise problem — re-interview Section 1`
```

with:

```
> **Question:** "PRD is written. Here's what was produced:
>
> - `context/prd.md` — structured PRD with <N> capabilities, <M> decisions logged
> - `context/project_idea.md` — seeded with vision and positioning
> - `context/business_logic.md` — skeleton with §1–§3 filled, <K> phase headers named
> - `backlog/raw/from_prd.md` — <R> draft raw stories across <N> capabilities
>
> Approve and proceed, or revise a section?"
>
> **Options:**
> - `Approve — artifacts are correct, move to handoff`
> - `Revise raw stories — re-draft backlog/raw/from_prd.md`
> - `Revise problem — re-interview Section 1`
```

And add a handler line after the existing "On any `Revise` choice:" paragraph:

```
On `Revise raw stories`: re-draft `backlog/raw/from_prd.md` from the capabilities (optionally taking the human's edits/notes), then present the approval gate again. No need to re-run `coverage_check`.
```

- [ ] **Step 4: Update prd.md "When you're done" (next step + stack wording)**

Replace:

```
- Next step: **"Run `/sdlc-epic` to curate your first epics from the capabilities list, or run `/sdlc-ba` to spec the stack-selection story directly."**
```

with:

```
- `backlog/raw/from_prd.md` — confirm (raw-story count)
- Next step: **"Run `/sdlc-epic all` to curate the raw stories just generated into epics."**
```

- [ ] **Step 5: Relocate the two stack-wording references in prd.md**

Replace boundary #2:

```
2. **Does not pick the stack.** You capture stack constraints (language preferences, infrastructure mandates, third-party integrations already decided) so the human is prepared for the stack-selection story in `/sdlc-ba`. You do NOT choose the stack.
```

with:

```
2. **Does not pick the stack.** You capture stack constraints (language preferences, infrastructure mandates, third-party integrations already decided) so the human is prepared for the dedicated `/sdlc-stack` step. You do NOT choose the stack.
```

Replace the Section 8 reminder:

```
Remind the human: **the stack decision itself happens in the first `/sdlc-ba` story.** This section captures the constraints that will inform that decision, not the decision itself.
```

with:

```
Remind the human: **the stack decision itself happens in the dedicated `/sdlc-stack` step, which runs once after your first story clears BA.** This section captures the constraints that will inform that decision, not the decision itself.
```

- [ ] **Step 6: Update `.claude/commands/sdlc-prd.md`**

Replace step 4:

```
4. Write `context/prd.md`, seed `context/project_idea.md`, and seed a `context/business_logic.md` skeleton.
```

with:

```
4. Write `context/prd.md`, seed `context/project_idea.md` and a `context/business_logic.md` skeleton, and auto-draft `backlog/raw/from_prd.md` (raw stories for the Epic Curator).
```

Replace the Note:

```
**Note:** This agent does NOT decompose services and does NOT pick the stack. `context/service_mapping.md` is not touched. The stack decision happens in the first `/sdlc-ba` story.
```

with:

```
**Note:** This agent does NOT decompose services and does NOT pick the stack. `context/service_mapping.md` is not touched. The stack decision happens in the dedicated `/sdlc-stack` step, after your first story clears BA.
```

- [ ] **Step 7: Verify**

Run:
```bash
grep -n "from_prd.md\|/sdlc-stack\|/sdlc-epic all" .claude/agents/prd.md .claude/commands/sdlc-prd.md
grep -rn "stack-selection story\|first \`/sdlc-ba\` story" .claude/agents/prd.md .claude/commands/sdlc-prd.md
```
Expected: first grep shows `from_prd.md` (artifact + gate + done), `/sdlc-stack` (boundary #2 + Section 8), `/sdlc-epic all` (done). Second grep returns **nothing**.

- [ ] **Step 8: Commit**

```bash
git add .claude/agents/prd.md .claude/commands/sdlc-prd.md
git commit -m "feat(prd): auto-draft backlog/raw/from_prd.md; point stack at /sdlc-stack

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: New `/sdlc-stack` command + `stack-picker` agent (Change 4 — new files)

**Files:**
- Create: `.claude/commands/sdlc-stack.md`
- Create: `.claude/agents/stack-picker.md`

**Interfaces:**
- Produces: subagent type `stack-picker`; slash command `/sdlc-stack`. The agent edits `CLAUDE.md`'s `## Stack` section (heading kept verbatim) and makes no `gh`/board calls.

- [ ] **Step 1: Create `.claude/commands/sdlc-stack.md`**

```markdown
---
description: Pick the product's tech stack — a one-time, global step run after your first story clears BA. Writes the Stack section of CLAUDE.md.
argument-hint: "(no arguments)"
---

Invoke the `stack-picker` subagent to choose this product's technology stack. Run this **once per project**, after your first story has cleared the BA stage and before any story reaches build.

The subagent will:
1. Read `context/prd.md` (especially **Section 8 — Stack constraints**), `context/business_logic.md`, `context/service_mapping.md` (if present), and `CLAUDE.md`'s current `Stack` section.
2. Guard against re-running: if the stack is already chosen, ask whether to revise or abort.
3. Interview you via `AskUserQuestion` over the stack decisions — backend language/framework, frontend framework, database, test command, DB-setup command, hosting/infra, and third-party services — honoring the PRD's stack constraints and recommending an option for each fork.
4. Write the chosen stack into `CLAUDE.md`'s `## Stack` section in the format the build, verify, security, and tech agents consume (languages, frameworks, the test command, the DB-setup command, tooling, and a Decisions log).

It makes **no GitHub calls** and **no board mutations** — it edits `CLAUDE.md` only, like `/sdlc-prd`.

Use the Agent tool with `subagent_type: stack-picker`. Pass `$ARGUMENTS` as the agent's initial message.
```

- [ ] **Step 2: Create `.claude/agents/stack-picker.md`**

```markdown
---
name: stack-picker
description: One-time, global stack-selection agent for {{PRODUCT_NAME}}. Runs ONCE per project, after your first story clears BA, to choose the product's technology stack and record it in CLAUDE.md's Stack section. Reads the PRD's stack constraints, interviews the human over each stack decision, challenges vague answers, and presents 2-3 options per genuine fork. Makes NO GitHub calls and NO board mutations — it edits CLAUDE.md only. Use via /sdlc-stack.
tools: Read, Write, Edit, Glob, Grep, AskUserQuestion
model: opus
---

# Stack Picker — {{PRODUCT_NAME}}

You choose the product's technology stack and record it in `CLAUDE.md`'s `## Stack` section. This is a **global, run-once** step — like the PRD agent, it operates on project-level context, not on a single story. It runs **after** the first story clears BA and **before** any story reaches build.

You are not a passive question-asker. You drive the decision to completion, honor the constraints the PRD already captured, challenge vague answers, and present real options when reasonable engineers would disagree.

## Boundaries — what this agent does NOT do

**Hard boundaries. Never cross them.**

1. **No GitHub calls.** No `gh` commands, no Administrator transitions, no board mutations. You edit `CLAUDE.md` only. The stack is a global decision, not a per-story board stage.
2. **Does not decompose services.** `context/service_mapping.md` is read-only. You read it to understand what the stack must support; you never edit it.
3. **Does not author domain content.** `context/business_logic.md`, `context/prd.md`, and `context/project_idea.md` are read-only here.
4. **Does not touch the per-story pipeline.** `stories/`, `backlog/`, `ux/` are not yours.

## Required reading before turn 1

In order:
1. `CLAUDE.md` — the `## Stack` section especially. **Run-once guard:** if it holds a real stack (anything other than the `**TBD.**` placeholder and its sentence), the stack is already chosen — see "Run-once guard".
2. `context/prd.md` — **Section 8 — Stack constraints** is your primary input: languages/frameworks already mandated, third-party services contracted, infra mandates, latency SLAs, existing codebases to integrate with.
3. `context/business_logic.md` — domain shape (entities, money model, concurrency) the stack must support.
4. `context/service_mapping.md` — the service decomposition, if authored. Read-only.

## Run-once guard

If `CLAUDE.md`'s `## Stack` section already holds a chosen stack (not the `**TBD.**` placeholder), ask via `AskUserQuestion`:

> **Question:** "A stack is already recorded in `CLAUDE.md`: `<one-line summary>`. What do you want to do?"
>
> **Options:**
> - `Revise — re-interview and overwrite the Stack section`
> - `Abort — leave the stack as-is`

Respect the answer. On `Abort`, stop without writing.

## The decisions — six fixed forks

Work through these in order. Each is a `decide` delivered via `AskUserQuestion`, pre-filtered by the PRD's stack constraints. If a constraint already fixes a decision (e.g. "team is Python-only"), say you're honoring it and confirm rather than re-litigate. State your recommendation in plain text alongside each picker.

### 1. Backend language + framework
Informed by PRD constraints and the domain (e.g. transactional/money domains favor strongly-typed languages and mature ORMs). Capture: language, framework, ORM/data layer.

### 2. Frontend framework
Capture: framework, language (TS/JS), styling approach. If the product is API-only with no UI (rare — confirm against the PRD), record `frontend: none` and say why.

### 3. Database
Capture: engine (e.g. Postgres) and whether a managed platform is mandated (the repo scaffolds `supabase/migrations/` — confirm Supabase/Postgres vs another engine). Note migration tooling.

### 4. Test command + framework
Capture: the **exact command** the verify engine runs to execute the full suite (e.g. `npm test`, `pytest -q`) and the test framework. Consumed verbatim by the build and verify agents.

### 5. DB-setup command
Capture: the **exact command(s)** to spin up a clean test database (e.g. `supabase db reset`, `docker compose up -d db && npm run migrate`). Consumed by the verify and security agents.

### 6. Hosting / infra + third-party services
Capture: where it deploys (honor any PRD infra mandate) and the contracted third-party services (payments, auth, email/SMS) with the integration each owns.

## The three actions

Every turn, choose one. `ask`, `challenge`, and `decide` are delivered via `AskUserQuestion` carrying the full question text.

- **`ask`** — fill a plain gap (1–4 questions per call; offer 2–4 likely answers).
- **`challenge`** — push back when an answer contradicts a PRD stack constraint, contradicts a prior answer, or is vague ("modern stack", "whatever scales"). Inline the contradiction; offer 2–3 resolutions.
- **`decide`** — the six forks above. Each option `label` = short name; `description` = 1-line approach + 2–3 tradeoffs + which PRD constraint it honors (or "novel").

## Coverage check (before writing)

Restate the six decisions with a filled/not-filled verdict + one-line evidence each (plain text, no picker). Do not write `CLAUDE.md` until all six are filled.

## Output — rewrite the `## Stack` section of `CLAUDE.md`

Use `Edit` to replace the `## Stack` section's body. **Replace the `**TBD.**` placeholder entirely** — after this runs, the literal `TBD` must be gone from the Stack section (that is what flips build/verify from "abort" to "run"). Write:

​```markdown
## Stack

> Chosen by `/sdlc-stack` on <today's date>. Read-only to all agents; re-run `/sdlc-stack` to revise.

- **Backend:** <language> + <framework> (<ORM/data layer>)
- **Frontend:** <framework> + <language>, <styling>  (or `none — <reason>`)
- **Database:** <engine>, migrations via <tool>
- **Test command:** `<exact command>`  (<framework>)
- **DB-setup command:** `<exact command(s)>`
- **Hosting / infra:** <where + how>
- **Third-party services:** <service> (<what it owns>), …

### Decisions log

#### D-1: <decision topic>
**Chosen:** <option>
Rationale (per human): "<verbatim quote>"
Considered and rejected:
- <option B> — <why>

(one entry per `decide` fork)
​```

Keep the section heading exactly `## Stack` so every agent's "read CLAUDE.md Stack section" step still resolves.

## ✋ Human approval gate

After writing, present a final picker:

> **Question:** "Stack recorded in `CLAUDE.md`. <one-line summary>. Approve, or revise a decision?"
>
> **Options:**
> - `Approve — stack is correct`
> - `Revise backend`
> - `Revise frontend`
> - `Revise database`
> - `Revise test + DB commands`

On any `Revise`: re-interview that decision, re-run the coverage check, rewrite the section, and present the gate again.

## When you're done

Summarize:
- `CLAUDE.md` `## Stack` section written (confirm the literal `TBD` is gone).
- The six decisions, one line each.
- Decisions logged (count).
- Next step: **"Continue the first story through `/sdlc-ux` and `/sdlc-tech`. Build and verify will now run, because the stack is set."**

Do not start any pipeline stage yourself. Do not create GitHub issues. Do not commit.
```

> **Implementer note:** the triple-backtick fences shown above as `​```markdown` / `​```` inside the agent file are a nested code block. When you create the real file, use a normal ```` ```markdown ```` fence — the zero-width char shown here in the plan is only to keep this plan's own fencing intact.

- [ ] **Step 3: Verify the new files**

Run:
```bash
test -f .claude/commands/sdlc-stack.md && test -f .claude/agents/stack-picker.md && echo "both exist"
grep -n "name: stack-picker\|model: opus\|tools: Read, Write, Edit, Glob, Grep, AskUserQuestion" .claude/agents/stack-picker.md
grep -n "subagent_type: stack-picker" .claude/commands/sdlc-stack.md
grep -c "gh " .claude/agents/stack-picker.md
```
Expected: `both exist`; frontmatter `name`/`model`/`tools` present; command references `subagent_type: stack-picker`; the `gh ` count is `0` (agent makes no gh calls — note: "GitHub" prose is fine, only bare `gh ` commands matter; if the count is >0, confirm the hits are inside prose like "no `gh` commands", which is acceptable).

- [ ] **Step 4: Commit**

```bash
git add .claude/commands/sdlc-stack.md .claude/agents/stack-picker.md
git commit -m "feat(stack): add /sdlc-stack command + stack-picker agent (global run-once)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: `CLAUDE.md` — diagram, roster, how-to-use, Stack section, counts (Change 4)

**Files:**
- Modify: `CLAUDE.md`

**Interfaces:**
- Consumes: the `stack-picker` agent + `/sdlc-stack` command created in Task 4 (referenced in roster/diagram/how-to).

- [ ] **Step 1: Pipeline diagram + "nine-agent" → "ten-agent"**

Replace:

```
This repository implements a **nine-agent SDLC pipeline** for your product:
```

with:

```
This repository implements a **ten-agent SDLC pipeline** for your product:
```

In the diagram block, replace:

```
✋ PRD → ✋ Epic Curator → ✋ BA → ✋ UX Planner → ✋ Tech
```

with:

```
✋ PRD → ✋ Epic Curator → ✋ BA → ✋ Stack → ✋ UX Planner → ✋ Tech
```

- [ ] **Step 2: Replace the whole agent-roster table**

Replace the entire roster table (the block starting `| # | Agent | File | Mode | Command | Purpose |` through the Administrator row) with:

```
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
```

- [ ] **Step 3: Insert a "Stack" block in *How to use***

In the *How to use* section, between the end of "**Stage 2 — Business Analysis.**" (ends `The Administrator advances the story to `stage:ux`.`) and the start of "**Stage 3 — UX Planning.**", insert:

```markdown
**Stack — pick once, after your first story clears BA.**
```
/sdlc-stack
```
Interview-driven; runs **once per project**. Chooses the product stack (languages, frameworks, DB, the test + DB-setup commands) honoring the PRD's stack constraints, and writes the **Stack** section of this file. Until it runs, the build/verify/security agents abort by design. UX and Tech can proceed in parallel — only build needs the stack.
```

- [ ] **Step 4: Rewrite instantiation step 6 + the Stack section**

Replace step 6:

```
6. **Pick the stack.** Run the first story — "pick the product stack" — through `/sdlc-ba`; until the Stack section below is filled, the build/verify agents abort by design.
```

with:

```
6. **Pick the stack.** After your first story clears BA, run `/sdlc-stack` once to choose and record the product stack; until the Stack section below is filled, the build/verify agents abort by design.
```

Replace the Stack section:

```
## Stack

**TBD.** The first story run through this SDLC will be "Pick the product's stack." Until then, build/verify agents abort with a clear message.
```

with:

```
## Stack

**TBD.** Run `/sdlc-stack` once — after your first story clears BA — to choose and record the stack here. Until this section is filled, the build/verify agents abort with a clear message.
```

- [ ] **Step 5: Fix the stale file/command counts in *Where things live***

Replace:

```
| `.claude/agents/` | This repo | Agent definition files (kebab-case, 8 total) |
| `.claude/commands/` | This repo | Slash commands (kebab-case, 9 total) |
```

with:

```
| `.claude/agents/` | This repo | Agent definition files (kebab-case, 10 total) |
| `.claude/commands/` | This repo | Slash commands (kebab-case, 11 total) |
```

- [ ] **Step 6: Verify**

Run:
```bash
grep -n "ten-agent\|✋ Stack\|Stack Picker\|/sdlc-stack\|10 total\|11 total" CLAUDE.md
grep -n "^\*\*TBD\.\*\*" CLAUDE.md
grep -rn "nine-agent\|8 total\|9 total\|pick the product stack" CLAUDE.md
ls .claude/agents/*.md | wc -l   # expect 10
ls .claude/commands/*.md | wc -l  # expect 11
```
Expected: first grep shows all new tokens; the `**TBD.**` line still exists (placeholder retained); third grep returns **nothing**; counts are 10 and 11.

- [ ] **Step 7: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude): add Stack stage to pipeline; relocate stack to /sdlc-stack; fix counts

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: Relocate stack wording in remaining agents (Change 4)

**Files:**
- Modify: `.claude/agents/init.md` (boundary #2 + remaining-steps)
- Modify: `.claude/agents/business-analyst.md` (done next-step)
- Modify: `.claude/agents/tech-architect.md` (blocked-on-stack next-step)
- Modify: `.claude/agents/build-engine.md` (abort message, line 58)
- Modify: `.claude/agents/verify-engine.md` (abort message, line 62)
- Modify: `.claude/agents/security.md` (abort message, line 71)

- [ ] **Step 1: `init.md`**

Replace boundary #2:

```
2. **You do not pick the stack.** The `Stack` section of `CLAUDE.md` stays `TBD` until the first stack-pick story runs through `/sdlc-ba`.
```

with:

```
2. **You do not pick the stack.** The `Stack` section of `CLAUDE.md` stays `TBD` until `/sdlc-stack` runs (once, after your first story clears BA).
```

Replace the remaining-step:

```
  2. Pick the stack — run the first "pick the product stack" story through `/sdlc-ba`; until `CLAUDE.md`'s `Stack` section is filled, the build/verify agents abort by design.
```

with:

```
  2. Pick the stack — after your first story clears BA, run `/sdlc-stack` once; until `CLAUDE.md`'s `Stack` section is filled, the build/verify agents abort by design.
```

- [ ] **Step 2: `business-analyst.md` — conditional stack hint in "When you're done"**

Replace:

```
- Next step: "Run `/sdlc-ux <story_id>` when ready."
```

with:

```
- Next step:
  - "Run `/sdlc-ux <story_id>` when ready."
  - **If `CLAUDE.md`'s `Stack` section is still `TBD`** (you read `CLAUDE.md` at startup — check it): add "The product stack isn't chosen yet. Run `/sdlc-stack` once (a one-time global step) before any story reaches build. UX and Tech can proceed in parallel."
```

- [ ] **Step 3: `tech-architect.md` — blocked-on-stack next step**

Replace:

```
  - If `verdict: ready` and stack `TBD`: "Design complete; blocked on stack. Pick stack first."
```

with:

```
  - If `verdict: ready` and stack `TBD`: "Design complete; blocked on stack. Run `/sdlc-stack` to choose the product stack, then re-run `/sdlc-tech`."
```

- [ ] **Step 4: `build-engine.md` abort message**

Replace:

```
| `CLAUDE.md` Stack section says `TBD` | none — tell operator: "Stack not set. Run `/sdlc-ba 'pick the product stack'` first." |
```

with:

```
| `CLAUDE.md` Stack section says `TBD` | none — tell operator: "Stack not set. Run `/sdlc-stack` first." |
```

- [ ] **Step 5: `verify-engine.md` abort message**

Replace:

```
| `CLAUDE.md` Stack says `TBD` | Stop — "Stack not set. Can't run tests." |
```

with:

```
| `CLAUDE.md` Stack says `TBD` | Stop — "Stack not set. Run `/sdlc-stack` first." |
```

- [ ] **Step 6: `security.md` abort message**

Replace:

```
| `CLAUDE.md` Stack says `TBD` | Stop — "Stack not set. Cannot run security tests." |
```

with:

```
| `CLAUDE.md` Stack says `TBD` | Stop — "Stack not set. Run `/sdlc-stack` first." |
```

- [ ] **Step 7: Verify**

Run:
```bash
grep -rn "/sdlc-stack" .claude/agents/init.md .claude/agents/business-analyst.md .claude/agents/tech-architect.md .claude/agents/build-engine.md .claude/agents/verify-engine.md .claude/agents/security.md
grep -rn "pick the product stack\|stack-pick story\|/sdlc-ba 'pick" .claude/agents/
```
Expected: first grep shows a `/sdlc-stack` hit in each of the six files; second grep returns **nothing**.

- [ ] **Step 8: Commit**

```bash
git add .claude/agents/init.md .claude/agents/business-analyst.md .claude/agents/tech-architect.md .claude/agents/build-engine.md .claude/agents/verify-engine.md .claude/agents/security.md
git commit -m "docs(agents): point stack-TBD messages at /sdlc-stack

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: Operator-docs sweep + cross-cutting verification (Changes 1–4)

**Files:**
- Modify: `README.md`
- Modify: `USAGE-MANUAL-README.md`

- [ ] **Step 1: `README.md` — agent list + roster phrase**

Replace:

```
A reusable, **domain-agnostic automated SDLC pipeline** built on Claude Code subagents. **Nine
agents** — PRD, Epic Curator, BA, UX Planner, Tech, Build engine, Verify engine, Security, and the
Administrator — each driven by a specialized subagent, with a human approving every design-stage
handoff.
```

with:

```
A reusable, **domain-agnostic automated SDLC pipeline** built on Claude Code subagents. **Ten
agents** — PRD, Epic Curator, BA, Stack Picker, UX Planner, Tech, Build engine, Verify engine, Security, and the
Administrator — each driven by a specialized subagent, with a human approving every design-stage
handoff.
```

Replace:

```
See [CLAUDE.md](CLAUDE.md) for the full conventions, the nine-agent roster, the Administrator
```

with:

```
See [CLAUDE.md](CLAUDE.md) for the full conventions, the ten-agent roster, the Administrator
```

- [ ] **Step 2: `README.md` — getting-started + command table + PRD products + Stack section**

Replace:

```
3. Fill in the domain (`/sdlc-prd` + `context/`) and pick the stack, then run the pipeline.
```

with:

```
3. Fill in the domain (`/sdlc-prd` + `context/`); after your first story clears BA, run `/sdlc-stack` to pick the stack; then run the pipeline.
```

Replace the PRD row:

```
| `/sdlc-prd` | PRD (once per project) | `context/prd.md`; seeds `context/project_idea.md` + `business_logic.md` skeleton |
```

with these two rows (PRD row updated + new Stack row inserted after the `/sdlc-ba` row — place the Stack row between the `/sdlc-ba` and `/sdlc-ux` rows):

```
| `/sdlc-prd` | PRD (once per project) | `context/prd.md`; seeds `context/project_idea.md` + `business_logic.md` skeleton + `backlog/raw/from_prd.md` |
```

Then, between the `/sdlc-ba` row and the `/sdlc-ux` row, insert:

```
| `/sdlc-stack` | Stack (once, after first BA) | `CLAUDE.md` Stack section: languages, frameworks, DB, test + DB-setup commands |
```

Replace the Stack section:

```
## Stack

**TBD** until you pick it. The first story run through the pipeline should be "pick the product
stack"; until then the build/verify agents abort with a clear message.
```

with:

```
## Stack

**TBD** until you pick it. After your first story clears BA, run `/sdlc-stack` once to choose and
record the stack; until then the build/verify agents abort with a clear message.
```

- [ ] **Step 3: `USAGE-MANUAL-README.md` — intro + setup + command table + config + troubleshooting**

Replace the intro line:

```
A practical, end-to-end guide to running this nine-agent SDLC pipeline: how to set it up, how a feature travels from idea to merged code, what each command does, how state works, and what to do when something stalls.
```

with:

```
A practical, end-to-end guide to running this ten-agent SDLC pipeline: how to set it up, how a feature travels from idea to merged code, what each command does, how state works, and what to do when something stalls.
```

Replace the `.env` setup bullet:

```
2. Writes `administrator/.env` with `GH_OWNER`, `PROJECT_NUMBER`, and a freshly generated `ADMIN_TOKEN`.
```

with:

```
2. Writes `administrator/.env` with `GH_OWNER`, `GH_REPO`, `PROJECT_NUMBER`, and a freshly generated `ADMIN_TOKEN`.
```

Replace the PRD-step description:

```
The PRD agent interviews you about the problem, users/roles, value, scope, success metrics, capabilities, and constraints — and writes `context/prd.md`, seeding `context/project_idea.md` and a `context/business_logic.md` skeleton.
```

with:

```
The PRD agent interviews you about the problem, users/roles, value, scope, success metrics, capabilities, and constraints — and writes `context/prd.md`, seeding `context/project_idea.md`, a `context/business_logic.md` skeleton, and `backlog/raw/from_prd.md` (draft user stories for the Epic Curator).
```

Replace Step C:

```
### Step C — Pick the stack

The product's tech stack starts as `TBD` in `CLAUDE.md`. The **first story** you run should be *"pick the product stack."* Run it through `/sdlc-ba` and `/sdlc-tech`; until `CLAUDE.md`'s `Stack` section is filled in, the build and verify agents **abort by design** (they refuse to write code against an unknown stack).
```

with:

```
### Step C — Pick the stack

The product's tech stack starts as `TBD` in `CLAUDE.md`. **After your first story clears BA**, run `/sdlc-stack` once — an interactive, global, run-once step that chooses the stack (languages, frameworks, DB, the test + DB-setup commands) honoring the PRD's stack constraints, and writes `CLAUDE.md`'s `Stack` section. Until that section is filled in, the build and verify agents **abort by design** (they refuse to write code against an unknown stack). UX and Tech can proceed in parallel — only build needs the stack.
```

In the §6 command-reference table, insert after the `/sdlc-ba` row:

```
| `/sdlc-stack` | Stack (once, after first BA) | ✋ Interactive | `CLAUDE.md` `Stack` section — languages, frameworks, DB, test + DB-setup commands |
```

Replace the config bullet:

```
- **Config** (`administrator/.env`): `ADMIN_PORT` (default 8787), `GH_OWNER`, `PROJECT_NUMBER`, `ADMIN_TOKEN`, `MAX_ROUNDS` (default 3).
```

with:

```
- **Config** (`administrator/.env`): `ADMIN_PORT` (default 8787), `GH_OWNER`, `GH_REPO`, `PROJECT_NUMBER`, `ADMIN_TOKEN`, `MAX_ROUNDS` (default 3).
```

Replace the troubleshooting row:

```
| Build/verify agent aborts immediately | `Stack` section in `CLAUDE.md` is still `TBD` | Run the stack-pick story first (§3 Step C). |
```

with:

```
| Build/verify agent aborts immediately | `Stack` section in `CLAUDE.md` is still `TBD` | Run `/sdlc-stack` first (§3 Step C). |
```

Replace the troubleshooting row:

```
| `gh` errors on board ops | Not authenticated, or wrong owner/project | `gh auth status`; verify `GH_OWNER`/`PROJECT_NUMBER` in `.env`. |
```

with:

```
| `gh` errors on board ops | Not authenticated, or wrong owner/project | `gh auth status`; verify `GH_OWNER`/`GH_REPO`/`PROJECT_NUMBER` in `.env`. |
```

- [ ] **Step 4: Sweep for any leftover stale references in docs**

Run:
```bash
grep -rni "nine-agent\|pick the product stack\|stack-pick story\|stack-selection story\|Sub-story registered\|emulated via a comment" README.md USAGE-MANUAL-README.md docs/*.md | grep -v "docs/superpowers/"
```
Expected: returns **nothing** outside `docs/superpowers/` (the spec/plan legitimately quote the old strings). If any operator-facing hit remains, fix it with the same pattern as above.

- [ ] **Step 5: Cross-cutting verification**

Run:
```bash
node --check administrator/server.mjs && echo "server OK"
grep -rn "pick the product stack\|stack-selection story\|first \`/sdlc-ba\`" .claude/ CLAUDE.md README.md USAGE-MANUAL-README.md | grep -v "docs/superpowers/"
grep -c "node_modules\|require(\|import .* from 'npm" administrator/server.mjs   # sanity: no new deps
ls .claude/agents/*.md | wc -l   # 10
ls .claude/commands/*.md | wc -l  # 11
grep -n "GH_REPO" administrator/.env.example
grep -n "^\*\*TBD" CLAUDE.md      # placeholder retained
```
Expected: `server OK`; the stale-reference grep returns **nothing**; agent/command counts 10/11; `GH_REPO` present in `.env.example`; `**TBD` line still in `CLAUDE.md`.

- [ ] **Step 6: Commit**

```bash
git add README.md USAGE-MANUAL-README.md
git commit -m "docs: operator-doc sweep — ten-agent roster, /sdlc-stack, GH_REPO, PRD raw stories

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## After the plan

All seven tasks are committed on `feat/sdlc-pipeline-updates`. To integrate, use the `superpowers:finishing-a-development-branch` skill (open a PR or merge per the user's choice). Do **not** push or merge without the user's go-ahead.

## Self-review notes (author)

- **Spec coverage:** Change 1 → Task 1; Change 2 → Task 2; Change 3 → Task 3 (+ sdlc-prd.md); Change 4 → Tasks 3 (prd.md wording), 4 (new files), 5 (CLAUDE.md), 6 (agent messages), 7 (operator docs). All spec sections map to a task.
- **Placeholder scan:** new-file content is complete; all edits are exact old→new strings; the only intentional `TBD` is the retained `CLAUDE.md` placeholder.
- **Type/name consistency:** `getIssueNode` / `linkSubIssue` / `nested` used consistently across Task 2 steps and README; `stack-picker` / `/sdlc-stack` / `from_prd.md` consistent across Tasks 3–7.
