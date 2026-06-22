---
name: eliminating-flaky-tests
description: Use when a test passes and fails intermittently, depends on sleeps or timing, leaks state between runs, or relies on wall-clock time or row ordering. Distinguishes genuine flakiness from a real race condition.
---

# Eliminating flaky tests

## Overview

A flaky test passes or fails without the code changing. Flakiness usually comes from one of four
sources: timing/sleeps, shared state between tests, wall-clock/timezone dependence, or
non-deterministic ordering. A flaky test is a bug in the test — **fix it or delete it; never
retry-until-green.**

**Core principle:** determinism. Same inputs → same result, every run, in any order. Wait on
conditions, not durations.

**Important distinction:** "two requests sometimes both claim the same resource" is **not**
flakiness — that is a real concurrency defect the test correctly caught. Do not silence it (see
writing-concurrency-tests).

## When to use

- A test is intermittently red in CI but green locally.
- A test contains `sleep(n)` or other fixed waits.
- Tests pass alone but fail in the full suite (or vice versa) → state leak.
- Passes depend on execution order.

## Quick reference

| Source | Symptom | Fix |
|---|---|---|
| Timing | `sleep(500)` then assert | wait for the *condition* (poll/await the event), not a duration |
| Shared state | passes alone, fails in suite | isolate: fresh tenant/rows per test; truncate/rollback between |
| Wall clock | fails at midnight / other TZ | inject a fixed clock; never assert directly on `now()` |
| Ordering | depends on insertion/return order | `ORDER BY` explicitly; never assume DB order |

## Example

```
// flaky: hopes the email job finished within 500ms
await sleep(500); expect(inbox.count).toBe(1)

// deterministic: wait for the observable condition
await waitFor(() => inbox.count === 1, { timeout: 5000 })
```

Seed each test its own `<tenant_id>` so two tests can't see each other's rows — which also
exercises tenant isolation for free.

## Common mistakes

- **Adding a retry wrapper** → hides the bug, slows the suite, erodes trust.
- **Bigger `sleep`** → still timing-dependent, just slower. Wait on the condition.
- **Calling a real race "flaky"** → that is a concurrency defect; escalate, don't mute.
- **Sharing fixtures across tests** → the #1 suite-level flake source.
