# V2 CI Gates — Required by `gate_merge`

## How `gate_merge` consumes these checks

The Administrator's `gate_merge` operation (`administrator/server.mjs`, function
`opGateMerge`, lines 652–686) calls:

```
gh pr checks <pr_link>
```

It parses every check reported on the PR. A check is considered green when its
state is `pass` or `success`. If **any** check is not green, `gate_merge`
returns `{ allowed: false, failing: [...] }` and the story cannot advance to
`done`.

There is **no hardcoded allowlist** in `server.mjs`. `gate_merge` does **not**
match checks by name — it blocks on _any_ check wired to the PR that is not
green. The gate names below are therefore a convention for humans and CI
authors, not something the server enforces: name your CI jobs after these gates
so the `gh pr checks` output is legible. Any check that fails blocks the merge
regardless of its name — these six are the minimum set that must exist and pass.

## Required check names

| Gate | Check name (as reported by `gh pr checks`) | What it verifies | How it is enforced | Status |
|---|---|---|---|---|
| Seam | `seam` | No SQL JOIN, FK, or schema reference that crosses a service boundary; each service owns its own schema exclusively | Static lint rule / AST scan over `src/` (script TBD once stack is picked) | **Advisory until stack picked** |
| Tenancy | `tenancy` | Every query against a tenant-owned table is filtered by the session-derived tenant identifier; no raw `WHERE` that bypasses the tenant column | Static lint rule or query-level test harness (script TBD once stack is picked) | **Advisory until stack picked** |
| Audit log | `audit-log` | Every write that changes a `status`, monetary, or permission field emits a structured audit log entry with before/after state and actor | Test coverage assertion over audit-log sink calls (script TBD once stack is picked) | **Advisory until stack picked** |
| Token swappability | `token-swappability` | No raw hex colour codes, hardcoded font names, or design-literal values in frontend source; all design tokens resolved via the token layer | Lint rule over `src/` frontend paths (script TBD once stack is picked) | **Advisory until stack picked** |
| Contract conformance | `contract-conformance` | Backend response shapes match the typed contract emitted by the Tech agent; no undocumented fields, missing required fields, or type mismatches | Contract test suite or schema-diff tool (script TBD once stack is picked) | **Advisory until stack picked** |
| Tests | `tests` | The full automated test suite passes (unit + integration) | `npm test` / project test runner (command TBD once stack is picked) | **Advisory until stack picked** |

## Advisory-until-stack-picked rule

The Stack section of `CLAUDE.md` is currently `TBD`. Until a product stack is
chosen and confirmed (by running the "Pick the product stack" story through
`/sdlc-ba`), **all six gates above are advisory**. Agents must not block a
`gate_merge` call purely because a conformance script does not yet exist;
instead they must record the gap as an Open Question and allow the pipeline to
continue.

Once the stack is confirmed, each gate listed as `TBD once stack is picked`
must be replaced with a real script or lint-rule invocation, and the Status
column updated to `Enforced`.

## Naming discrepancy

The task brief specifies the six gate names above. The current `server.mjs`
implementation does **not** hardcode any gate names — it reflects whatever
check names GitHub reports for the PR. This means:

- If CI is configured to run checks named exactly as in the table above, `gate_merge` will report them correctly.
- If CI uses different names (e.g. `contract` instead of `contract-conformance`), `gate_merge` will still report those names faithfully, but this doc will be out of sync with the actual check names.

**Action required when stack is picked:** confirm that each CI workflow's
`name:` field (or job name) matches the check name listed here exactly, then
remove this discrepancy note.
