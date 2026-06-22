# Stories — Per-Story Artifact Shards

## Why folders no longer encode state

In V1, story stage was represented by physical folder location (`work_in_progress/` vs `output/`). V2 eliminates this because:

- **The GitHub project board is the single source of truth (SSOT) for stage.** The Administrator agent owns all board writes; no other agent moves files between stage folders.
- **Stable paths enable concurrent work.** When two stories are in flight simultaneously, agents can read/write their respective `stories/us_<slug>/` directories without any contention or risk of collision on shared folder trees.
- **Auditability is cleaner.** Every artifact for a story is co-located; reviewers and agents load a single directory rather than hunting across `work_in_progress/` subtrees.

## Path convention

Each story lives at exactly one stable path for its entire lifecycle:

```
stories/us_<slug>/
```

The slug is the same `us_<short_snake_slug>` assigned at BA time (e.g. `us_org_signup`). It never changes. The GitHub board `Status` column reflects the current stage; the folder does not.

## Six artifact files

| File | Owning Agent | Purpose |
|---|---|---|
| `spec.md` | Business Analyst | Story spec, acceptance criteria, and flat screens list |
| `ux.md` | UX Planner | Per-story UX delta — screen flows, component decisions, copy |
| `tech.md` | Tech Architect | Typed contract slot, schema/migrations, test charter, threat model |
| `test_plan.md` | Verify Engine | Coverage matrix mapping every AC + EDGE to a test; run results |
| `security.md` | Security Agent | Security findings — only generated when story is flagged sensitive |
| `context_pack.md` | Context Pack Agent | Pre-digested per-service domain slice for this story; replaces full re-reads of `business_logic.md` |

## Template

`stories/_template/` contains skeleton versions of all six files. When the BA agent creates a new story shard it copies this template to `stories/us_<slug>/` and fills in the frontmatter and sections.

## Notes

- Agents read `stories/us_<slug>/context_pack.md` instead of re-reading all of `context/business_logic.md` on every run.
- `security.md` is optional — only present when the story carries a sensitivity flag (set in `tech.md`).
- All six files use YAML frontmatter; the keys are defined in each skeleton.
