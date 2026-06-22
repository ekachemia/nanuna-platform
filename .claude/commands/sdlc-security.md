---
description: Run the Security agent for a story — authorized risk-triggered testing against the threat model
argument-hint: <story_id>   — e.g. us_org_signup
---

# sdlc-security

Invoke the `security` subagent. Argument: `$ARGUMENTS` (format: `<story_id>`).

Parse `$ARGUMENTS` to extract `STORY_ID` (single token).

## Trigger condition (required reading before running)

The security agent runs **only on stories where the Tech agent set `sensitivity: true`** in `tech.md` and the Administrator has applied the `security-required` label. Invoking it on a non-sensitive story causes an immediate, clean abort — no findings file is created.

## What the security agent will do

1. Read `stories/<story_id>/tech.md` frontmatter — abort immediately if `sensitivity: false`.
2. Read the **Threat Model** section of `tech.md` (assets at risk, threat vectors, controls required) as its primary input.
3. Exercise the threat surface against the local/staging app across the authorized realms: auth, money/settlement, PII/KYC, tenancy/RLS, file upload, admin.
4. Apply the **confirmation bar**: only findings that are concretely reproduced are marked `open` (confirmed). Suspected-but-unconfirmed findings are logged as `unconfirmed` and do NOT block the merge.
5. Write results to `stories/<story_id>/security.md`.
6. On **clean** (no confirmed open findings): emit `advance {from: security, to: done}` to the Administrator.
7. On **confirmed findings**: increment the loop counter in `security.md` frontmatter, emit `advance {from: security, to: dev}` with the round number. The Administrator's loop guard escalates to `stage:blocked` after `MAX_ROUNDS`. After the build engine fixes the confirmed findings, re-run this command to re-verify.

## Loop counter

The security agent tracks feedback-loop rounds in `stories/<story_id>/security.md` (`loop_counter` frontmatter). Each `security→dev` emission increments this counter and includes it in the `summary` field sent to the Administrator. If the Administrator returns `{status:"escalated"}`, the story is now `stage:blocked` — human intervention required.

## Authorized scope

Testing is scoped to **{{PRODUCT_NAME}}'s own services only**. The agent will never test third-party systems, exfiltrate production data, or touch production unless explicitly authorized in `CLAUDE.md`. Out-of-scope vectors are documented but not attempted.

## Never

The security agent never fixes code. If it finds a confirmed vulnerability, it documents it in `security.md` and sends the story back to the build engine. It never calls `gh issue`, `gh label`, or `gh project` directly.

## Usage examples

```
/sdlc-security us_org_signup          # run security review (only works if sensitivity: true)
/sdlc-security us_payment_capture     # re-run after dev fixes confirmed findings
```

Use the Agent tool with `subagent_type: security`. Pass the resolved `STORY_ID` as the agent's initial message.
