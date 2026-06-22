# business_logic.md — {{PRODUCT_NAME}}

> **Template file.** This is the deep domain doc every SDLC agent loads on every run. The
> section scaffold below is a *recommended* structure — the engine's coverage checklists and
> the agents' "challenge" logic expect to find, somewhere in here: who the **roles** are, what
> the **entities/tables** are, the **workflow phases**, the **money model**, the **tenancy
> model**, what must be **audited**, and the **hardest concurrency edge cases**. Replace every
> `<fill me in>`, rename/renumber sections to fit your domain, then delete this quote block.
>
> Agents cite sections **by number** ("§7 says…"), so once a section is authored, its number
> becomes a stable reference used across user stories and tech designs. Keep numbering stable
> as the doc grows — append new sections rather than renumbering old ones.

---

## §1 — Overview & positioning

`<fill me in: 2–3 paragraphs. What the product is, the core domain, and the single most
important design fact (mirror project_idea.md's "most important design fact"). Everything else
in the schema should follow from it.>`

## §2 — Glossary

`<fill me in: define every domain term the specs will use, verbatim. Agents reference these by
name and will not paraphrase. One line each.>`

- **`<Term>`** — `<definition>`

## §3 — Roles & multi-tenancy

`<fill me in:>`
- **Canonical roles** — the fixed set of roles the agents map every story onto (e.g.
  `org_admin`, `member`, `viewer`, per side). The epic-curator and BA classify stories by role.
- **Tenancy spine** — the column(s) that scope data to a tenant (e.g. `tenant_id`, `org_id`,
  or a pair of mutually-exclusive ids). **Every query that reads tenant-owned data must filter
  on it**, derived from the auth session, never from client input. This section anchors the
  `scoping-tenant-queries` skill.

## §4…§N — Workflow phases

Walk the product's lifecycle as **numbered phases**. Each phase is a coherent slice of the
workflow (e.g. onboarding → core action → transaction → settlement). The epic-curator classifies
raw stories into these phases; the BA's coverage checklist asks "which phase?" for every story.

### §4 — `<Phase name>`
`<fill me in: the trigger, the entities/tables it touches, the state transitions
(which `.status` columns move from→to), and which role(s) act.>`

### §5 — `<Phase name>`
`<fill me in>`

*(repeat per phase — most products have 5–12)*

## §M — Entities & schema

`<fill me in: the tables, their key columns, ownership, and especially the state-machine columns
(`.status` and its legal transitions). Use UPPERCASE table names — agents cite them verbatim,
e.g. `ORDERS`, `INVOICES`.>`

## §M+1 — Money model

`<fill me in — or state "no money flows in this product">`: fees, commissions, invoices,
payments, payouts, ledgers. **Currency travels with every money column.** This drives the
"money implications" item in the BA and tech-architect coverage checklists.

## §M+2 — Audit requirements

`<fill me in: which mutations must write an audit trail.>` A good default: **every status,
money, or permission change, and every security event** (signup, login, verification, payout)
leaves a trail with before/after state. This section anchors the `writing-audit-logs` skill.

## §M+3 — Hardest edge cases ("golden" races)

`<fill me in: the handful of concurrency / edge scenarios that MUST hold under load>` — e.g.
two requests racing for the same resource, idempotent webhook handling, monotonic invoice
numbering, double-submit. These become the **"golden" tests** the tester runs on *every* story
(non-skippable). Number them (§M+3.1, §M+3.2, …) so specs and tests can cite each one. This
section anchors the `writing-concurrency-tests` skill.

## §M+4 — External integrations

`<fill me in — or "none in v1">`: payment provider, e-signature, messaging/notification
channels, etc. For each, note the idempotency strategy and how webhooks are validated and
de-duplicated.
