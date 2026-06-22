# UX Planner — Batch Directory

The UX Planner accumulates per-story flat screens into **batches** before synthesising them into the durable `ux/app_map.md`. Each batch is a single file in this directory.

---

## Batch lifecycle

```
Find open batch
    │
    ├─ found → use it
    └─ not found → create batch_<n+1>.md  (status: open)
         │
         ▼
Accumulate flat screens from the invoking story
into the open batch's flat-screen list.
         │
         ▼
Synthesis triggered?
    │
    ├─ no  → leave batch open, stop
    └─ yes → re-synthesise the full accumulated set into ux/app_map.md
              mark batch status: synthesized
              (next invocation will create a new batch)
```

**Rules:**
- At most one batch may carry `status: open` at any time.
- Synthesis can be triggered explicitly (human instruction) or by agent policy (e.g. after N stories accumulate).
- Once synthesized, a batch is never modified again — it is an immutable record of what was included.
- `ux/app_map.md` reflects the union of all synthesized batches plus any currently-open batch if synthesis was triggered.

---

## File format — `batch_<n>.md`

```markdown
---
status: open          # open | synthesized
opened_at: YYYY-MM-DD
stories_included:
  - us_<slug_1>
  - us_<slug_2>
---

## Flat Screens

<!-- One entry per screen implied by each included story. Append; never delete. -->

### [us_<slug_1>] <Screen Name>
- **Purpose:** <what this screen does>
- **Entry points:** <how the user reaches it>
- **Key actions:** <primary user actions on this screen>
- **API calls (read):** <endpoints read on load>
- **API calls (write):** <endpoints triggered by actions>

### [us_<slug_1>] <Another Screen Name>
...

### [us_<slug_2>] <Screen Name>
...
```

**Notes:**
- `n` in `batch_<n>.md` is a monotonically increasing integer starting at 1.
- Each flat-screen entry is prefixed with the story id in brackets so it is traceable after synthesis.
- Append new entries below existing ones; do not reorder or delete.
- When `status` flips to `synthesized`, record the synthesis date by adding `synthesized_at: YYYY-MM-DD` to the frontmatter.
