# V2 SDLC — Planning Doc

> **Status:** design — approved in brainstorming, pending team review.
> **Created:** 2026-06-21 · **Owner:** Zuka Alavidze · **Supersedes (conceptually):** the V1 pipeline described in `CLAUDE.md`.
>
> **Why this exists.** V1 of the SDLC pipeline shipped a full product (178 backend stories, ~94 frontend
> stories) and in doing so exposed where the *process* — not the product — was the bottleneck. This doc is
> the blueprint for a **V2 SDLC template** we can reuse across future projects and iterations. It folds in
> seven concrete lessons from V1, adds four new agents (PRD, UX Planner, Security, Administrator), and
> settles the architectural forks that were open. It is a *planning* doc, not yet a binding agent contract;
> the agent prompts and slash commands are written from it in a follow-on implementation plan.

---

## How to read this document

| Section | What it covers |
|---|---|
| §1 | The seven V1 lessons this design answers |
| §2 | The six architectural shifts (the "what changed and why") |
| §3 | The V2 agent roster (one row per agent) |
| §4 | End-to-end flow + the gate/autonomy map |
| §5 | State & GitHub object model (the SSOT) |
| §6 | The Administrator contract — the fixed bookkeeping sequence |
| §7 | The de-duplicated build+verify engine |
| §8 | Per-agent specs (inputs, outputs, gates, handoff) |
| §9 | Feedback loops |
| §10 | Repo & artifact layout |
| §11 | Migration: V1 → V2 |
| §12 | Decisions log (the forks we settled) |
| §13 | Out of scope (YAGNI) |
| §14 | Open items for team review |

A ✋ marks a **hard human approval gate**; a ⚙ marks an **autonomous** (subagent) stage.

---

## §1 — The seven V1 lessons this design answers

These came out of running the V1 pipeline end-to-end. Each maps to a concrete V2 design decision.

| # | V1 lesson | V2 answer | Where |
|---|---|---|---|
| 1 | **Interactive vs. autonomous is a hard fault line** — `AskUserQuestion` pickers don't render in dispatched subagents, so interactive agents must run in the main session and autonomous ones batch questions into reports. | Keep the split, but make it intentional: design stages (PRD→Tech) are interactive/main-session; build stages are autonomous. The **Administrator** absorbs the GitHub work so interactive agents stay "pure." | §2.1, §3 |
| 2 | **Triple bookkeeping is fragile** — file location + GitHub issues + git PRs were hand-synced and demonstrably drifted (orphan issues, board-vs-files, rate-limit firefights). | Collapse three state systems to two. **GitHub Projects is the single state SSOT**; folders stop being state; a **single-writer Administrator** is the only thing that mutates GitHub. | §2.2, §5, §6 |
| 3 | **Contracts are prose and drift** — tech stories were "indicative," migration numbers "indicative," the FE lane already bypasses the tech story to read merged code. | Make binding contracts **machine-checkable** (typed interface from the Tech agent, CI-enforced). Prose stays advisory. Keep FE-reads-merged-code as a second net. | §2.3, §3 (Tech), §7 |
| 4 | **The two lanes are ~80% duplicate machinery** — backend dev/test and frontend dev/test are near-copies. | **One parameterized build+verify engine** instantiated per layer. | §2.4, §7 |
| 5 | **Designed for one story, used in waves** — the per-story human gate was effectively bypassed during the 178-story wave build. | Model the real units: **project inception (PRD, once)**, then per-story flow with the gates the team actually wants, and explicit feedback loops instead of manual re-runs. | §2.6, §4, §9 |
| 6 | **Discipline was prompt-enforced, not mechanically enforced** — seam/audit/tenancy rules lived as instructions double-checked by other instructions; the only real backstop (CI) was advisory. | Promote invariants to **CI/lint gates** the Administrator requires green before `→done`. | §2.5, §6 |
| 7 | **Context is re-read wholesale** — every agent reloaded the 145 KB `business_logic.md` + all service docs every run. | **Per-story context packs**: pre-digested, per-service slices instead of full re-reads. | §2.5 |

---

## §2 — The six architectural shifts

### 2.1 Intentional interactive/autonomous split
Design stages **PRD → Epic → BA → UX → Tech** are interactive and run in a human's main session (the team chose hard gates on every design stage; pickers require it). Build stages **dev → verify → security** are autonomous subagents. The Administrator is the seam that lets interactive agents offload all GitHub bookkeeping.

### 2.2 Single-writer Administrator; GitHub is the state SSOT; folders stop being state
With **five people working concurrently**, the source of truth must *serialize* concurrent writes. Git does not — it *merges*, which is the wrong semantics for state and the root of V1's drift. A server does. Therefore:

- **GitHub Projects v2 holds state** (stage, lane, assignee, status) — concurrency-safe, one live shared view.
- **The repo holds artifacts, sharded per story** at stable paths — five people on five stories touch five different files, so no contention.
- **Stage is a board field/label, not a folder.** The V1 `work_in_progress/ → output/` move is deleted. Three drift-prone state systems → two: **GitHub state + git branches**, with files as pure content.
- **The Administrator is the only writer to GitHub** — a single writer-*role*, invoked at each handoff, not a global process. Because GitHub serializes, concurrent Administrator invocations (one per active story) are safe, as long as two people never drive the same story (the assignee model prevents that).

### 2.3 Binding contracts are machine-checkable
The Tech agent emits a **typed interface contract** (types/route signatures), not only prose. CI fails if the backend diverges from it. The FE lane continues to bind to the **merged backend code** as a second safety net.

### 2.4 One parameterized build+verify engine
`dev(layer)` and `verify(layer)` are each defined once and instantiated for `layer = backend` and `layer = frontend`, parameterized by contract source, write paths, review lenses/skills, and tooling. See §7.

### 2.5 Mechanical enforcement + context packs
Seam (no cross-schema SQL/JOIN/FK), audit-log, tenant-scoping, and token-swappability become **CI/lint checks** the Administrator requires green before allowing `→done`. Each story carries a **context pack** (pre-digested per-service slice) so no agent re-reads the full domain doc.

### 2.6 Feedback loops are first-class
`verify→dev`, `security→dev`, and `design→upstream` are explicit, labeled board transitions the Administrator drives — replacing V1's "stop and have a human re-run a slash command."

---

## §3 — The V2 agent roster

| # | Agent | New? | Mode | Primary input (contract) | Emits | Gate |
|---|---|---|---|---|---|---|
| 0 | **PRD** | NEW | Interactive | the business idea (human interview) | PRD doc; seeds `context/` | ✋ |
| 1 | **Epic Curator** | kept | Interactive | raw backlog / PRD capabilities | epics + story sub-issues | ✋ |
| 2 | **BA** | kept | Interactive | a story (from an epic) | story spec + **flat screen list** | ✋ |
| 3 | **UX Planner** | NEW | Interactive | accumulated **flat screens** from BA specs | app-level UX map (journeys/routes/nav/endpoint binding) | ✋ |
| 4 | **Tech** | kept+ | Interactive | story spec + UX map | **typed contract** + schema + **test charter** + **threat model** | ✋ |
| 5 | **Build engine** — `dev(be)` then `dev(fe)` | merged | ⚙ Autonomous | contract (be); merged backend code (fe) | code/tests/migrations on branch + PR | PR ✋ |
| 6 | **Verify engine** — `verify(be)` then `verify(fe)` | merged | ⚙ Autonomous | the dev's PR + the test charter | tests + coverage matrix; merges on green | PR ✋ |
| 7 | **Security** | NEW | ⚙ Autonomous, risk-triggered | the threat model + the built code | findings; blocks merge; loops to dev | PR ✋ |
| 8 | **Administrator** | NEW | Invoked at every handoff | a transition request from any agent | **all** GitHub mutations + board state | — |

**The Tech gate is the pivot:** it is the last human gate and the first to emit machine-enforceable outputs (typed contract, threat-model sensitivity flag, test charter). Everything after it is autonomous *because* the contract is locked there.

---

## §4 — End-to-end flow

```
✋ PRD ─► ✋ Epic Curator ─► ✋ BA ─► ✋ UX Planner ─► ✋ Tech
  │          │                │         │                │
  │   (business idea)   (story specs   (groups the     (typed contract +
  │                      + flat         flat screens     schema + test
  │                      screens)       into journeys/   charter + threat
  │                                     routes/nav)      model: sensitive?)
  └─ seeds context/ layer                                       │
                                                                ▼
                       ┌──────────────────  serial, autonomous  ───────────────────┐
                       │  ⚙ dev(be) ─► ⚙ verify(be) ─► ⚙ dev(fe) ─► ⚙ verify(fe)    │
                       │     (FE binds to the MERGED backend code — the real contract)│
                       └────────────────────────────┬───────────────────────────────┘
                                                     ▼
                               sensitive? ─yes─► ⚙ Security ─► findings block merge ─► loop to dev(be|fe)
                                   │ no
                                   ▼
                                ✋ PR review ─► merge ─► done

  ── ADMINISTRATOR is the only writer to GitHub at every ─► transition (issues, labels, fields, sub-issues) ──
```

### Gate & autonomy map

| Stage | Mode | Human gate | Runs where |
|---|---|---|---|
| PRD, Epic, BA, UX, Tech | Interactive | ✋ explicit approval to advance | main session (per developer) |
| dev(be/fe), verify(be/fe) | Autonomous | the **PR** is the gate | subagent / background |
| Security | Autonomous (risk-triggered) | the **PR** is the gate; findings block merge | subagent / background |
| Administrator | Deterministic | none (it executes approved transitions) | invoked at each handoff |

---

## §5 — State & GitHub object model (the SSOT)

### GitHub Projects v2 = state SSOT
All stage/lane/assignee/status lives on the board. Repo files never encode stage.

### Issue hierarchy (the fixed sequence)
```
Epic issue (type:epic)
  └─ Story sub-issue (type:user-story)        ← real GitHub sub-issues, not checklist items
        body:
          ## BA spec    — summary + link to stories/us_<slug>/spec.md
          ## Tech design — summary + typed-contract ref + link to stories/us_<slug>/tech.md
```
The **"two descriptions per story"** requirement is satisfied by **one story sub-issue whose body the Administrator maintains in two sections** (BA, Tech) — not two separate issues. The full artifacts live in the repo; the issue body holds the synced summaries + links.

### Two-axis labels
- `stage:` ∈ `{ prd, epic, ba, ux, tech, dev, test, security, blocked, done }` — `blocked` is the loop-escalation target when an agent exceeds `MAX_ROUNDS` feedback rounds; requires human intervention to unblock.
- `lane:` ∈ `{ be, fe }`

Orthogonal, so the label set stays small: "all frontend stories in dev" = `stage:dev` + `lane:fe`. A story carries exactly one `stage:` at a time; `lane:` is set at the dev/test boundary and flipped `be → fe` when the backend lane completes.

### Project fields
`Status` (Todo / In Progress / Done), `Assignee`, plus the `stage`/`lane` labels mirrored as single-select fields for board grouping.

### The three layers, kept separate
| Layer | Holds | Concurrency model |
|---|---|---|
| **GitHub Projects** | state (stage, lane, status, assignee) | server-serialized — safe for 5 writers |
| **Repo (`stories/us_x/`)** | artifacts (spec, ux, tech, test plan, security) | sharded per story — no cross-story contention |
| **git (Platform-APP)** | code (`feat/<id>`, `feat/fe_<id>`) | per-branch — as today |

---

## §6 — The Administrator contract (the fixed bookkeeping sequence)

The Administrator is the **only** agent that calls `gh`. Every other agent produces an artifact and emits a **transition request**; the Administrator executes it. It exposes a small, fixed operation set:

| Operation | When | What it does (the sequence) |
|---|---|---|
| `register_epic(epic)` | Curator approves an epic | create epic issue → `stage:epic` → add to project #1 → Status=Todo → assignee |
| `register_story(story, epic)` | Curator proposes a story | create **sub-issue** under the epic → body with empty BA/Tech sections → `stage:ba` (no `lane:` — lane is set at the dev boundary via `set_lane`) → add to project → Status=Todo → assignee |
| `advance(story, from→to)` | any stage approval/handoff | flip `stage:` label `from→to` → update Status → append the completed stage's summary to the issue body → post a transition comment linking the artifact/PR |
| `set_lane(story, be\|fe)` | dev/test boundary | flip `lane:` |
| `flag_security(story, sensitive)` | Tech emits threat model | add/remove a `security-required` marker so the pipeline knows to invoke the Security agent |
| `gate_merge(story)` | before `→done` | verify required CI checks are green (seam, tenancy, audit-log, token-swappability, contract conformance, tests) → only then allow merge/`done` |
| `epic_close_check(epic)` | a story reaches `done` | close the epic when all sibling stories are `done` or `dropped` |

**Operational rules (encoded V1 lessons):**
- Batch writes; prefer **REST** for close/comment/assign; reserve **GraphQL** (Projects field edits) and back off on rate limits.
- Never auto-create labels — fail loudly if a label is missing.
- Idempotent: re-running a transition that already happened is a no-op, not a duplicate.
- One assignee per active story; refuse a transition if the requester isn't the assignee (prevents two people driving one story).

---

## §7 — The de-duplicated build+verify engine

Two engine definitions, each instantiated per layer. The parameters:

| Parameter | `layer = backend` | `layer = frontend` |
|---|---|---|
| **Contract source** | the Tech agent's typed contract + tech story | the **merged backend code** (real interface) |
| **Write paths** | `services/<svc>/`, `supabase/migrations/`, `tests/<svc>/` | `apps/web/modules/<svc>/`, `tests/web/<svc>/` |
| **Branch** | `feat/<id>` | `feat/fe_<id>` (off `main`) |
| **Review lenses / required skills** | audit-logs, tenant-scoping, seam, concurrency | a11y, i18n, token-swappability (§0.1), behavior-over-snapshot |
| **Tooling** | — | playwright, shadcn, magic, figma (MCP) |
| **Mechanical gates** | no cross-schema SQL/JOIN/FK; audit on status/money/permission; tenant scoping | no raw hex/font/name; strings via i18n; required UI states present |

- `dev(backend)` runs first; `verify(backend)` merges it; **then** `dev(frontend)` runs against the now-merged backend; `verify(frontend)` merges it. Serial, FE-after-BE — the proven, drift-free order.
- `verify(layer)` builds a coverage matrix from the Tech agent's **test charter**, fills gaps, runs the suite, categorizes failures, and on green merges the PR. It never modifies product code (it loops `verify→dev` instead).

---

## §8 — Per-agent specs

### §8.0 PRD agent (NEW, interactive, ✋)
- **Purpose:** turn a business idea into a product requirements document at **project inception** (runs once per project, not per feature).
- **Method:** a fixed interactive question template — problem, target users/roles, value, scope boundaries, success metrics, high-level capabilities, constraints. Challenges vague answers; presents options for genuine forks.
- **Inputs:** the human interview.
- **Outputs:** `context/prd.md`; **seeds** `context/project_idea.md` and an initial `context/business_logic.md` skeleton.
- **Boundary (deliberate):** the PRD agent does **not** decompose services. `context/service_mapping.md` remains a human architecture session — mirroring V1 discipline that agents never invent services.
- **Handoff:** emits capabilities to the Epic Curator; Administrator registers nothing yet (epics are created at curation).

### §8.1 Epic Curator (kept, interactive, ✋)
- **Purpose:** group raw/PRD-derived stories into epics, dedupe, flag domain conflicts. As V1, but it no longer touches GitHub directly.
- **Outputs:** epic files + proposed stories.
- **Handoff:** calls `Administrator.register_epic` and `register_story` per proposed story.

### §8.2 BA agent (kept+, interactive, ✋)
- **Purpose:** deepen a single story into a testable spec (the V1 5-action model: calibrate/ask/challenge/decide/coverage-check).
- **New output:** in addition to ACs/EDGEs, the BA emits the **flat screen list** for the story (the raw screens it implies) — the feedstock for the UX Planner.
- **Outputs:** `stories/us_<slug>/spec.md`.
- **Handoff:** `Administrator.advance(story, ba→ux)`.

### §8.3 UX Planner (NEW, interactive, ✋)
- **Purpose:** take the **accumulated flat screens** from BA specs (potentially hundreds) and **combine** them into coherent user journeys, UX flows, routing, navigation, and endpoint bindings.
- **Cadence:** a **re-synthesis pass** over the whole accumulated set whenever the backlog grows materially — not per-story-in-isolation (that is what produced V1's ~31 flat broker tabs; see `docs/frontend_ux_batches.md`).
- **Output:** the durable, append-only **app-level UX map** `ux/app_map.md` (nav tree, screen catalog, journeys, route map, screen↔endpoint bindings) + per-story UX deltas in `stories/us_<slug>/ux.md`.
- **Handoff:** `Administrator.advance(story, ux→tech)`.

### §8.4 Tech agent (kept+, interactive, ✋)
- **Purpose:** design how the story is built across **backend and frontend**, locking the contract.
- **Outputs:**
  1. a **typed interface contract** (machine-checkable; CI enforces backend conformance);
  2. schema changes / migrations (indicative numbers, reconciled at merge);
  3. a **test charter** — the scenarios the logic tester must cover (not the test code itself; the verifier authors cases);
  4. a **threat model** — flags whether the story is security-sensitive (auth/money/PII/tenancy/upload/admin) and names its pain points for the Security agent.
- **Handoff:** `Administrator.advance(story, tech→dev)` and `flag_security(story, sensitive?)`.

### §8.5–8.6 Build & Verify engines (merged, ⚙ autonomous)
See §7. Hard stops (story↔design contradiction, impossible design, missing data path, seam break, undeclared dependency) become `design→upstream` loop transitions rather than free-text "ask the human."

### §8.7 Security agent (NEW, ⚙ autonomous, risk-triggered)
- **Trigger:** only when the Tech agent's threat model flagged the story sensitive (`security-required`).
- **Scope:** authorized testing of **our own app only** — auth, money/settlement, PII/KYC, tenancy/RLS, file upload, admin realm.
- **Behavior:** drives the threat-model pain points; **confirmed findings block the merge** and flip `stage:security → stage:dev` (be or fe) with the finding recorded on the PR. Re-verified after the dev fix.
- **Boundary:** never fixes code; never touches a non-sensitive story.

### §8.8 Administrator (NEW)
See §6.

---

## §9 — Feedback loops

| Loop | Trigger | Transition the Administrator drives |
|---|---|---|
| **verify → dev** | a code-bug / seam-violation / guideline-violation finding | `stage:test → stage:dev` (same lane); failure commented on PR |
| **security → dev** | a confirmed security finding | `stage:security → stage:dev` (be or fe); merge blocked |
| **design → upstream** | dev/verify hits a story↔design contradiction or impossible design | `→ stage:tech` (or `stage:ba`) with the question recorded; no manual slash-command re-run |

The point: a defect or contradiction is a **state transition on the board**, not a human remembering to re-invoke a command.

---

## §10 — Repo & artifact layout

```
SDLC/  (this repo)
  context/
    prd.md                ← PRD agent (seed)        project_idea.md   ← PRD seed, human-owned
    business_logic.md     ← human-owned (agent edits gated, as V1)
    service_mapping.md    ← human architecture session (read-only to agents)
    service_documentations/<svc>.md   ← append-only by curator/BA/tech (as V1)
  ux/
    app_map.md            ← UX Planner durable, append-only app-level map
  stories/
    us_<slug>/            ← ALL of a story's artifacts, sharded per story (stable path)
      spec.md             (BA)        ux.md          (UX delta)
      tech.md             (Tech: contract + schema + test charter + threat model)
      test_plan.md        (verify)    security.md    (security findings, if sensitive)
      context_pack.md     (pre-digested per-service slice — replaces full re-reads)
  docs/
    v2_sdlc_plan.md       ← this doc
    frontend_ux_batches.md
  .claude/agents/ , .claude/commands/   ← V2 agent prompts + slash commands (built from this plan)

Platform-APP/  (product monorepo — unchanged)
  apps/web/ , services/<svc>/ , supabase/migrations/ , tests/ , docs/decisions/
```

There is **no** `work_in_progress/` or `output/` split in V2 — a story's stage is read from the board, and its artifacts live at one stable path for its whole life.

---

## §11 — Migration: V1 → V2

V2 is a template for *future* projects, but the existing SQUARE METER repo can adopt it incrementally:

1. **Stand up the board model first** — create the `stage:`/`lane:` two-axis labels and the Status field; backfill existing issues. (Labels are human-created; agents never auto-create.)
2. **Build the Administrator** — the single-writer agent + its operation set (§6). Until it exists, nothing else can be "pure."
3. **Refactor one existing lane pair into the parameterized engine** (§7) to prove the de-dup, then delete the duplicate prompts.
4. **Strip GitHub/`gh` choreography from every other agent** — they emit transition requests to the Administrator instead.
5. **Migrate artifacts to `stories/us_<slug>/`** and retire the `work_in_progress/ → output/` move. A small script can fold the current split folders into per-story folders.
6. **Add the new agents** (PRD, UX Planner, Security) — PRD/UX are net-new design stages; Security hooks onto the Tech threat-model flag.
7. **Promote the advisory CI checks to required** (seam, tenancy, audit, token-swappability, contract conformance) and wire `gate_merge` to them.

Order matters: **Administrator + board model are the foundation** (steps 1–2); everything else depends on them.

---

## §12 — Decisions log (forks settled in brainstorming)

| Fork | Decision | Rationale |
|---|---|---|
| FE/BE: split or single agent? | **Split roles, serial BE→FE, de-duplicated into one engine** | FE binds to merged backend code (kills drift); different review lenses/tooling/owners; real pain was duplication, not the split. |
| Source of truth with 5 concurrent writers | **GitHub Projects = state SSOT; folders stop being state; repo artifacts sharded per story; Administrator = single writer** | Concurrent writes must be serialized by a server; git merges (wrong for state). Survives 5 people; collapses 3 state systems to 2. |
| Human gates | **Every design stage (PRD, Epic, BA, UX, Tech) is a hard gate**; build/verify/security autonomous with PR as the gate | Team's explicit choice — maximum control over direction-setting stages. |
| UX Planner grain | **App-level durable map; BA-fed batch re-synthesis** | The job is to *combine* hundreds of flat screens into journeys/routes — inherently cross-story; per-story planning produced V1's flat-nav sprawl. |
| Security agent | **Risk-triggered (by Tech threat model); blocks merge; loops to dev** | Per-story security wastes effort on non-sensitive stories; closes the feedback loop V1 lacked. |
| Label model | **Two-axis: `stage:` × `lane:`** | Avoids label explosion; keeps board queries simple. |
| "Two descriptions per story" | **One sub-issue, two maintained body sections (BA + Tech)** | GitHub issues have one body; Administrator keeps both sections synced to the repo artifacts. |
| PRD ↔ context layer | **PRD seeds `context/`; service decomposition stays a human architecture session** | Avoids two domain-owners; preserves V1 discipline that agents never invent services. |

---

## §13 — Out of scope (YAGNI)

- **Contract-first parallel lanes** — rejected in favor of serial BE→FE (simpler, proven; revisit only if serialization becomes the bottleneck).
- **Auto service creation** by any agent — service decomposition stays human.
- **Per-story security testing** — risk-triggered only.
- **A global state ledger file** — the conflict trap for concurrent writers; state lives on GitHub.
- **A reconcile-after-the-fact Administrator** — rejected; the Administrator is the *only* writer, so there is nothing to reconcile.

---

## §14 — Open items for team review

These are intentionally left for the team to confirm before the agent prompts are written:

1. **Typed contract format** — what exactly the Tech agent emits as the machine-checkable contract (TypeScript types in a shared package? OpenAPI? Zod schemas?) and how CI enforces conformance.
2. **Context-pack generator** — who/what produces `context_pack.md` per story (a step in the BA/Tech stage, or a small standalone tool).
3. **Security tooling** — which authorized testing tooling the Security agent uses, and whether it runs against a local instance or a preview deploy.
4. **PRD question template** — the actual interview script (problem / users / value / scope / metrics / constraints) to standardize across future projects.
5. **Administrator runtime** — invoked inline by each agent vs. a thin always-available service; and how it authenticates `gh` consistently across 5 developers' sessions.

---

*Next step: on approval of this plan, produce an implementation plan (agent prompts + slash commands + the Administrator + the board/label setup) — built in the dependency order of §11.*

---

## §15 — Resolutions (post-review)

### Three owner decisions

| Decision | Rationale |
|---|---|
| **Plan-first execution** — a written implementation plan is approved by the human before any build work begins. | Avoids building in the wrong direction; forces scope clarification up front; gives the human a review checkpoint before autonomous agents run. |
| **Administrator runtime = thin always-on local service** (settles §14 item 5) — the Administrator runs as a persistent local Node.js service (`node administrator/server.mjs`) holding `gh` auth for the session; agents POST to it via HTTP. | A persistent service avoids re-authenticating `gh` on every invocation; "thin and local" keeps it simple (no cloud infra); HTTP gives clean agent isolation — agents never shell out to `gh` directly. |
| **UX Planner owns its batch lifecycle** — it finds the open batch or **creates one if none exists**, accumulates flat screens, and re-synthesizes (settles the UX-grain fork) — implemented as a per-story "fits app_map?" gate plus a batch re-synthesis pass. | Per-story-in-isolation planning produced V1's flat-nav sprawl; the batch model forces cross-story coherence. Having the UX Planner own batch creation removes the dependency on a human to pre-create a batch before running `/sdlc-ux`. |

### Seven robustness fixes folded into the build

| # | Fix | Rationale |
|---|---|---|
| 1 | **Feedback loops carry a max-round counter → escalate to `stage:blocked`** | Prevents infinite `verify→dev` or `security→dev` cycles; forces human review at the hard cases. |
| 2 | **Typed contract is a pluggable slot with a Stack=TBD advisory fallback** | The exact format (TypeScript, OpenAPI, Zod) is a stack-specific choice; the slot is reserved but not forced before the stack is picked. |
| 3 | **UX split into per-story "fits app_map?" gate + batch re-synthesis** | The gate catches individual regressions early; batch re-synthesis handles the cross-story coherence job — separating them keeps each pass cheap. |
| 4 | **Context pack has a defined producer (Tech stage sub-step) + schema** | Eliminates ambiguity about who creates `context_pack.md`; a defined schema lets agents rely on its structure rather than parsing free-form prose. |
| 5 | **Administrator idempotency via read-before-write** | Every mutating operation queries current issue state first; if the story is already at the target stage it returns `{status:"noop"}`, making retried transitions safe. |
| 6 | **`stage:backlog` dropped; pre-dev stories carry no `lane:`** | Stories are born `stage:ba` (registered by the Curator); `lane:` is set only at the dev boundary via `set_lane`. Removes the spurious `lane:be` that §6 `register_story` previously applied at birth. |
| 7 | **Stack selection has an explicit home** — PRD captures constraints; decision is a dedicated gated step (`/sdlc-stack`) run once after the first story clears BA. | Prevents the stack from drifting into ad-hoc agent prompts; keeps the PRD as the single source of initial constraints. |

### §14 items status

| §14 item | Status |
|---|---|
| Item 5 — Administrator runtime | **SETTLED** — thin always-on local service (see decision above). |
| UX-grain fork (§12) | **SETTLED** — per-story gate + batch re-synthesis owned by UX Planner (see decision above). |
| Item 1 — Typed contract format | **Documented pluggable slot** — format is a choice-at-stack-pick; the slot is reserved in the Tech agent output and `tech.md` schema. |
| Item 3 — Security tooling | **Documented pluggable slot** — tooling is a choice-at-stack-pick; the Security agent prompt names the slot but does not hard-code a tool. |
| Item 2 — Context-pack generator | **Resolved** — Tech stage sub-step produces `context_pack.md` per story; schema defined in `docs/v2_board_setup.md`. |
| Item 4 — PRD question template | **Resolved** — fixed interview template baked into the PRD agent prompt. |
