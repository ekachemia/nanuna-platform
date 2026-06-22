# Design — Generic SDLC Pipeline Template

> **SUPERSEDED — V1 ONLY.** This document describes the V1 five-stage pipeline (Epic Curation →
> BA → Tech → Implementation → Testing). It is superseded by:
> - **[../v2_sdlc_plan.md](../v2_sdlc_plan.md)** — V2 design (nine-agent roster, Administrator,
>   board SSOT, per-story shards)
> - **[v2_implementation_plan.md](v2_implementation_plan.md)** — V2 build plan
>
> Retained for historical reference; do not use as a guide for new work.

> **Provenance / rationale doc.** This explains how the V1 template was built and the conventions
> it follows. It's safe to delete once you've instantiated the template for your product.

## What this is

A reusable, domain-agnostic copy of a five-stage automated SDLC pipeline
(Epic Curation → Business Analysis → Tech Design → Implementation → Testing) driven by Claude Code
subagents. It was derived by stripping a specific real-estate B2B product out of a working
pipeline, leaving the engine intact and the domain blank.

## What was kept vs. blanked

**Kept verbatim (the engine):**
- The five subagents (`epic-curator`, `business-analyst`, `tech-architect`, `developer`, `tester`)
  and all their mechanics — the five actions (calibrate / ask / challenge / decide /
  coverage_check), the coverage checklists, frontmatter schemas, output formats, the two-step
  handoff pickers, and failure handling.
- The six slash commands (`/sdlc-epic`, `/sdlc-ba`, `/sdlc-tech`, `/sdlc-dev`, `/sdlc-test`,
  `/sdlc-status`).
- The **file-movement state machine** (`work_in_progress/ ↔ output/`) — file location is the
  canonical pipeline state.
- The append-only service-doc discipline (`<!-- auto-managed -->` / `<!-- human-only -->`).
- The five committed engineering skills (audit logs, tenant scoping, concurrency tests,
  test-case design, flaky tests) — kept, with examples genericized.
- The GitHub-issue mirroring flow (parameterized).
- The **Stack = TBD** bootstrap: the first story run through the pipeline picks the stack.

**Blanked to fill-in skeletons:**
- `context/project_idea.md`, `context/business_logic.md`, `context/service_mapping.md` — each a
  scaffold with a recommended section structure and `<fill me in>` prompts.
- `context/service_documentations/` — keeps `_template.md` + `README.md`; the per-service files
  are yours to author.
- `work_in_progress/**` and `output/**` — emptied to README placeholders.

## Genericization contract (the tokens you'll fill in)

| Placeholder | Meaning |
|---|---|
| `{{PRODUCT_NAME}}` | your product's name |
| `<GH_OWNER>` / `<PROJECT_NUMBER>` | GitHub org/user + project-board number (optional) |
| `<service>` | a service name from `service_mapping.md` |
| `<ENTITY>` / `<AUDIT_TABLE>` | a table name in your schema |
| `<tenant_id>` | your multi-tenancy scoping key |
| `<role>` / `<side>` | a canonical role / a side of your product |
| `us_<slug>` / `epic_<slug>` | story / epic id placeholders |

The mechanism behind each domain concept is preserved — audit on every status/money/permission
write, golden concurrency tests that always run, tenant scoping from the session, currency
travelling with money columns — just untied from the original domain.

## Instantiating

See **[../CLAUDE.md](../CLAUDE.md) → "Instantiating this template"** for the step-by-step:
set `{{PRODUCT_NAME}}`, set the GitHub placeholders (or drop the GitHub steps), populate
`context/`, then run the first story to pick the stack.
