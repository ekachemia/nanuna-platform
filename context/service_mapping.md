# service_mapping.md — {{PRODUCT_NAME}} Services

> **Template file.** The master **service decomposition** — the single source of truth the SDLC
> agents (`tech-architect`, `epic-curator`) read on every run to map "this story touches table
> `X`" → "this story modifies service `Y`". Authored by humans in an architecture session;
> **read-only to agents** (if a story implies a new service, the tech-architect *escalates*, it
> does not invent one). Until you fill this in, the tech-architect aborts with "service
> decomposition not yet authored" — which is correct: pick your services first. Replace every
> `<fill me in>`, then delete this quote block.

---

## At a glance

| # | Service | What it is | Side |
|---|---|---|---|
| 1 | **`<Service>`** | `<one line>` | `<which side / "foundational" / "internal">` |
| 2 | **`<Service>`** | `<one line>` | `<…>` |

Most B2B SaaS land at **4–8 services**. Don't over-decompose while boundaries are still moving.

---

## Service descriptions

### 1. `<service>`
`<fill me in: the bounded context — what it owns, where its responsibility starts and ends, and
what it explicitly does NOT own (helps disambiguate against neighboring services).>`

*(repeat per service)*

---

## Tables by service

**Bold** = explicit decision recorded below. *Italic* = future tables not in v1 yet.

### `<service>`
- `TABLE_ONE`, `TABLE_TWO`

*(repeat per service)*

---

## Dependencies — who calls whom

Synchronous RPC dependencies at request time. "X → Y" means X calls Y synchronously and Y must
be available for X to handle that request.

`<fill me in. Identify:>`
- **Foundational services** — no inbound synchronous dependencies (e.g. auth/identity). Used by
  everyone.
- **Leaf services** — nothing depends on them; the cleanest seams to extract later.

---

## Critical cross-service flows

The 2–3 flows that span services and need explicit design care. For each:

### Flow 1: `<name — e.g. the system's most important state change>`
- **Trigger:** `<what kicks it off>`
- **Within `<service>` (single transaction):** `<the atomic core>`
- **Events fanned out:** `<→ service: event (effect)>`
- **Design care:** `<outbox / saga / idempotency key — how you guarantee downstream effects land
  exactly once>`

---

## Decisions log — where ambiguous tables landed

For audit: the tables whose owning service wasn't obvious from the schema alone, each decided in
an architecture session.

| Table | Goes to | Reason |
|---|---|---|
| `<TABLE>` | `<service>` | `<why this service owns it>` |

---

## Layout note

Early on, a single `service_mapping.md` (this file) is easiest — the whole decomposition is
visible at once. Once 6–8 services stabilize, you may split into one file per service under
`context/service_documentations/<service>.md` (see that folder's `README.md` + `_template.md`).
The agents accept either layout; the transition is mechanical.
