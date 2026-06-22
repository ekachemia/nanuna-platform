# sdlc-pipeline-template

A reusable, **domain-agnostic automated SDLC pipeline** built on Claude Code subagents. Five
stages — Epic Curation → Business Analysis → Tech Design → Implementation → Testing — each driven
by a specialized subagent, with a human approving every handoff.

This is a **blank template**. Point it at any product by filling in `context/` and replacing the
`{{PRODUCT_NAME}}` placeholder; the pipeline machinery works unchanged.

## Getting started

1. Open this directory in Claude Code.
2. Follow **[CLAUDE.md](CLAUDE.md) → "Instantiating this template"** to set `{{PRODUCT_NAME}}`,
   the optional GitHub placeholders, and populate `context/`.
3. Run the pipeline.

## The pipeline

| Command | Stage | Produces |
|---|---|---|
| `/sdlc-epic <file\|all>` | Epic curation | grouped epics from a raw backlog |
| `/sdlc-ba "<feature>"` | Business analysis | a structured user story |
| `/sdlc-tech us_<slug>` | Tech design | a tech story (architecture + decisions) |
| `/sdlc-dev us_<slug>` | Implementation | code + tests |
| `/sdlc-test us_<slug>` | Testing | coverage matrix + run results |
| `/sdlc-status` | — | pipeline dashboard |

See [CLAUDE.md](CLAUDE.md) for the full conventions, the file-movement state machine, and the
agent ground rules.

## Stack

**TBD** until you pick it. The first story run through the pipeline should be "pick the product
stack"; until then the dev/test agents abort with a clear message.
