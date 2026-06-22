---
story_id: <fill me in>
services:
  - <fill me in>
generated_by: <fill me in — agent name + date, e.g. "tech-architect 2026-06-22">
source_sections:
  - <fill me in — §ref from business_logic.md, e.g. "§3.2 Payment Invariants">
---

# Context Pack — <fill me in — story title>

<!-- This file is a pre-digested per-service domain slice for THIS story only.
     Agents load this file instead of re-reading all of context/business_logic.md.
     Include only the entities, workflows, and invariants directly relevant to this story.
     Source sections are cited in the frontmatter `source_sections` list. -->

## Service: <fill me in>

### Relevant Entities

<!-- List only the entities from business_logic.md that this story reads or writes. -->

- **<EntityName>:** <fill me in — fields and constraints relevant to this story>

### Relevant Workflows

<!-- Excerpt only the workflow steps from business_logic.md that this story participates in. -->

1. <fill me in>

### Invariants That Apply

<!-- Copy verbatim only the invariants from business_logic.md that this story must uphold. -->

- <fill me in>

---

## Service: <fill me in — repeat block per service in frontmatter `services` list>

### Relevant Entities

- <fill me in>

### Relevant Workflows

1. <fill me in>

### Invariants That Apply

- <fill me in>

---

## Cross-Service Dependencies

<!-- Note any events, API calls, or shared data that cross service boundaries for this story. -->

| From | To | Mechanism | Notes |
|---|---|---|---|
| <fill me in> | <fill me in> | event / HTTP / shared DB | <fill me in> |
