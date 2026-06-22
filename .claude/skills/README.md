# .claude/skills/ — project skills (travel with the repo)

These skills are **committed to the repo**, so every teammate who clones it gets them
automatically — no personal install, no plugin dependency, identical behaviour on every device.
(Personal skills in `~/.claude/skills/` and plugin skills like `superpowers:*` do **not** travel;
that is why these live here.)

They encode reusable engineering expertise — audit trails, tenant isolation, concurrency,
test-case design — tuned to whatever domain you describe in `context/business_logic.md`.
Domain-specific orchestration stays in the agent prompts; these skills hold the *how*.

## Skills

| Skill | Used by | When it fires |
|---|---|---|
| `writing-audit-logs` | developer | a mutation changes a status/money/permission field |
| `scoping-tenant-queries` | developer | any query/endpoint touching tenant-owned data (anti-IDOR) |
| `writing-concurrency-tests` | tester | a feature has a race — shared resource, numbering, webhooks |
| `designing-test-cases` | tester | filling the coverage matrix beyond the listed ACs |
| `eliminating-flaky-tests` | tester | a test is intermittently red, timing-dependent, or order-dependent |

The `developer` and `tester` agents have `Skill` in their `tools:` and cite the relevant skills
as `REQUIRED SUB-SKILL` in their prompts, so invocation is reliable rather than left to chance.

## Adding or editing a skill

Follow `superpowers:writing-skills`: the `description` states *when to use* (not what it does),
keep one good example, and verify an agent actually applies it before committing. Stack-specific
skills (e.g. test-framework setup) should be added once the product stack is chosen.
