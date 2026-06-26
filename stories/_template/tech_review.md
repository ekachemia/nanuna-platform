---
story_id: <fill me in>
reviewer: design-critic
reviewed_at: <fill me in>
verdict: pass | block
blocking_findings: 0
advisory_findings: 0
sensitivity_confirmed: <true | false>
---

# Independent design review — <fill me in — story title>

<!-- Written by the design-critic (/sdlc-tech-review). Read-only review of tech.md against spec.md
     with fresh context. On `pass` the critic owns the tech→dev advance; on `block` the design
     returns to /sdlc-tech. The critic never edits tech.md or spec.md. -->

## Traceability

<!-- Every AC-N and EDGE-N from spec.md must be addressed in the design AND covered by a Test Charter
     scenario. An uncovered AC is blocking. -->

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 | yes — <where> | yes — <line> | ok |
| EDGE-1 | <yes/no> | <yes/no> | <ok / BLOCKING — uncovered> |

## Findings

<!-- One entry per gap. severity = blocking (ships a wrong/incomplete/unsafe system) or advisory. -->

### F-1 (blocking · <dimension>) — <title>
<the gap, the specific race / AC / field, why it matters>
**Suggested fix:** <what tech.md should change>  **Ref:** <AC-N / §section>

### F-2 (advisory · <dimension>) — <title>
<...>

## Verdict

<!-- block if ≥1 blocking finding; otherwise pass. -->

<pass: contract is sound and fully covered — advancing to dev>
<block: N blocking findings — return to /sdlc-tech to address>
