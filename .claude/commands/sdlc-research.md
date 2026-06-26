---
description: Deep web research on a third-party integration (out of pipeline — no board, no gh)
argument-hint: <service name>  (e.g. Stripe, "Twilio SMS", Auth0)
---

Invoke the `integration-researcher` subagent. The third-party service to research is:

$ARGUMENTS

The subagent will:
1. Confirm the exact product/edition and the one-line use case (reading `context/prd.md` stack/constraints if present).
2. Search broadly, then read the official docs/pricing/API reference/SDKs deep; cross-check disputed facts; note dates on anything time-sensitive.
3. Write a decision-ready dossier to `context/service_documentations/integrations/<service>.md` — API surface, auth model, pricing & limits, SDKs, compliance, effort/risks, a recommendation, and cited sources.
4. Summarize the headline recommendation and top risks.

This is an **out-of-pipeline** helper: it makes **no** GitHub calls, **no** Administrator transitions, and is **not** a board stage. Record the actual decision later via `/sdlc-stack` or in a story's `tech.md`.

Use the Agent tool with `subagent_type: integration-researcher`. Pass `$ARGUMENTS` as the agent's initial message.
