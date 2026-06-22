# work_in_progress/backlog/

The pre-BA stage. Raw user stories come in, structured epics go out.

```
backlog/
├── raw/      ← you drop your input MD files here (e.g. customer_stories_v1.md)
└── epics/    ← the epic-curator agent writes one .md per epic here
```

## Workflow

1. Add a markdown file under `raw/` with your list of "As a `<role>`, I want `<capability>`,
   so that `<benefit>`" stories. Format is forgiving — bullets, headings, paragraphs all work.

2. From Claude Code, run:
   ```
   /sdlc-epic customer_stories_v1.md
   ```
   or to process every raw file at once:
   ```
   /sdlc-epic all
   ```

3. The curator parses, classifies, groups, flags duplicates and conflicts (asking you for
   substantive merge decisions), and writes one `epic_<slug>.md` per group under `epics/`. It
   also auto-updates the relevant `context/service_documentations/<service>.md` files
   (append-only).

4. **Review each epic file.** The "Logic of combination" section shows exactly which raw stories
   were combined, merged, moved, or flagged — and why.

5. Resolve any "Open Questions" with stakeholders (e.g. conflicts with `business_logic.md`).

6. For each proposed story inside an epic, run `/sdlc-ba "<story text>"` to start deep business
   analysis. Each proposed story carries both a **Confidence** rating and a **Service**
   annotation to guide the BA stage.
