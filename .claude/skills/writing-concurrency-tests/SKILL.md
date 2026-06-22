---
name: writing-concurrency-tests
description: Use when a feature touches a shared resource, sequence numbering, payouts, webhooks, or any state two requests could hit at once, and you need tests that actually catch the race instead of passing by luck. Requires real parallel transactions, not mocks.
---

# Writing concurrency tests

## Overview

The hardest bugs are races (see your `business_logic.md` hardest-edge-cases / golden-races
section): two requests claiming the same resource, duplicate sequence numbers, double payouts,
replayed webhooks. These are invisible to mocked tests — a mock runs serially and always
"passes." You must drive **real parallel transactions against a real database** and assert the
invariant holds.

**Core principle:** if you didn't run it in parallel against a real DB, you didn't test the
race. Mocks cannot reproduce a real concurrency defect.

## When to use

- The golden cases (always run): two-requests-one-resource, unique-key collision,
  cancel-vs-commit, resource closed mid-flight, unknown/duplicate webhook.
- Any feature with a uniqueness constraint, a counter/sequence, a "first/only one wins" rule, an
  idempotency key, or a state transition two actors can trigger.

## Quick reference

| Race shape | Test shape | Assert |
|---|---|---|
| Two claims, one resource | Fire N requests in parallel | exactly one succeeds; others get the defined rejection; no double-claim |
| Sequence numbering | N parallel creates | numbers unique & gapless per your rule |
| Webhook replay | Same webhook delivered twice | second is a no-op (idempotent) |
| Cancel vs commit | Cancel and commit in parallel | one canonical outcome; money state consistent |

## Example (pseudo-code — adapt to the chosen stack)

```
// real test DB, no mocks
const resource = seedResource({ status: 'available' })
const clients = seedClients(10)

const results = await Promise.all(
  clients.map(c => claimResource(resource.id, c.id))   // fire simultaneously
)

expect(results.filter(r => r.ok)).toHaveLength(1)            // exactly one wins
expect(rowCount('<claim_table>', { resource_id: resource.id, status: 'active' })).toBe(1)
// the losers get the defined rejection response, not a 500
```

## Common mistakes

- **Mocking the DB** → the race vanishes; the test is theater. Use the real test DB.
- **`await`-ing each call in a loop** → that is serial, not parallel. Fan out, then await all.
- **Asserting only the winner** → also assert the losers' behaviour and the row count.
- **Calling a real race "flaky"** → "sometimes two win" is the concurrency bug, not flakiness.
  Escalate it (see eliminating-flaky-tests for the distinction).
