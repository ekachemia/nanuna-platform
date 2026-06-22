# backlog/raw/ — raw story dumps (human input)

Drop raw user-story lists here as `<source>.md` (e.g. `customer_stories.md`). Format-tolerant:
bullets, numbered lists, headings, or "As a `<role>`, I want `<capability>`, so that `<benefit>`"
lines all work.

Then run:

```
/sdlc-epic <source>.md        # one file
/sdlc-epic all                # every file in this directory
```

The `epic-curator` parses these, classifies each story, and groups them into epics under
`../epics/`. It never rewrites your raw files — they're preserved verbatim as source citations.
