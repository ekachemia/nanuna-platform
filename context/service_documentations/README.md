# context/service_documentations/

The per-service detail files for your product. **Authored by humans** in a separate architecture session — never invented by the SDLC agents. **Read by every agent** that needs to know where code lives, primarily the `tech-architect`. Read-only to agents: if a story implies a new service or a boundary shift, the tech-architect *escalates*; it does NOT modify these files. (Agents only *append* to the `<!-- auto-managed: append-only -->` sections.)

## Two layouts — pick whichever fits your phase

**Early in the project** (recommended starting point):
- A single file — `context/service_mapping.md` — with one `##` section per service.
- Easier to write, easier to see the whole decomposition at once, lower friction while boundaries are still being figured out.

**Once decomposition is stable** (typically after 6–8 services emerge):
- One file per service: `context/service_documentations/<service-name>.md`.
- Cleaner ownership in git, easier to point to a single file in conversation, room to grow each description without crowding others.

The agents accept either layout. The transition is mechanical — copy each section from the unified file into its own file.

## Filename convention (per-file layout)

`<service-name>.md` — short, kebab-case. E.g. `identity.md`, `billing.md`, `catalog.md`. Use the same name the human team uses in conversation.

## What goes in each file

Use `_template.md` as a starting point. The minimum useful set:

| Section | Why it matters |
|---|---|
| **Summary** | One paragraph the agent reads first to orient |
| **Entities owned** | Source-of-truth list; the tech-architect uses this to map "story touches `X` table" → "story modifies service Y" |
| **Entities read from other services** | Detects cross-service flows; informs the integration-mechanism decision |
| **Workflows supported** | Maps to `business_logic.md` workflow-phase sections |
| **Public API surface** | What other services can call |
| **Events published / consumed** | Async integration map |
| **Persistence** | DB / schema choice — informs migration strategy |
| **Critical invariants** | Rules the service enforces internally |

## How the tech-architect uses these

On every run, the tech-architect:

1. Reads every `.md` in this directory (skipping `README.md` and `_template.md`).
2. Builds a map: `table_name → owning_service`.
3. When the spec mentions touching a table, looks up the owning service.
4. Adds a coverage-checklist item: "Service ownership: which service does this story modify? If cross-service, what's the integration mechanism?"
5. If a story implies a table or workflow that doesn't fit ANY existing service, **escalates** via `Challenges back to BA` with `verdict: needs_architecture_review` — it does not invent a new service.

## How the epic-curator uses these

Lightly. When grouping stories into epics, the curator also notes which service each story would belong to. If an epic naturally spans services, the "Logic of combination" section calls that out (it's often a signal the epic should be split, or that a cross-service event flow is needed).

## When to update these files

The trigger is the **kind of change**, not the cadence ("after every story"). Apply this test: *"Does another service depend on this change?"*

| Change | Update description? |
|---|---|
| New table / endpoint / private method **internal** to one service, no other service depends on it | **No** — lives in the design doc and the code, not here |
| New **public API** consumed by another service | **Yes** — it's a cross-service contract |
| New **event** subscribed by another service | **Yes** — same |
| New **dependency** on another service's API/event | **Yes** — update the consumer's description |
| **Boundary shift** (table moves between services, scope changes) | **Yes** — and review the architecture explicitly |
| Deprecation / removal | **Yes** — note the deprecation with a date |

When does the trigger get noticed? The tech-architect flags it via `service_description_review_needed: yes` in the design's frontmatter. The human reads the flag, reviews the design, and updates the description manually. **The agent never writes the human-only sections here.**

Other valid triggers:
- Initial decomposition (one-time architecture session before any feature runs).
- Periodic review (quarterly, or when a stream of `needs_architecture_review` escalations from the tech-architect suggests the decomposition is wrong).
- After a service split or merge.
