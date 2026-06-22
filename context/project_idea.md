# project_idea.md — {{PRODUCT_NAME}}

> **Template file.** Replace every `{{PRODUCT_NAME}}` and `<fill me in>` below with your
> product's reality, then delete this quote block. This is the high-level vision every SDLC
> agent reads first. Keep it to ~one page; the deep detail lives in `business_logic.md`.

**{{PRODUCT_NAME}} is `<one-sentence positioning>`.** `<fill me in: the elevator pitch — what it is and who it's for>`

## The problem

`<fill me in: what's broken today that this replaces — the manual stack, the failure modes, the cost>`

## Audiences — who uses it

| Side | Who | What they do | Pays {{PRODUCT_NAME}}? |
|---|---|---|---|
| `<side A>` | `<role / title>` | `<what they accomplish here>` | `<yes/no + pricing model>` |
| `<side B>` | `<role / title>` | `<what they accomplish here>` | `<yes/no + pricing model>` |

Define each distinct user **side** (a single-sided product may have just one row). The value
in a multi-sided product usually lives in the **cross-side handoffs** — name them here.

## The wedge and the prize

`<fill me in: what earns adoption first (the wedge), and where the real value / revenue /
network effects compound (the prize)>`

## The single most important design fact

`<fill me in: the ONE invariant the whole schema follows from — e.g. a hard separation between
two entity types, the tenancy rule, an immutable ledger. The business-analyst and
tech-architect lean on this constantly when challenging contradictions.>`

---

For the full, end-to-end domain — roles, entities, workflow phases, money flow, edge cases,
glossary — read [business_logic.md](business_logic.md). It is the source of truth. Every agent
in this SDLC loads it on every run.
