---
checkpoint: pre-dev
generated_at: 2026-06-26
advisory_only: true
---

# Optimization advice — pre-dev

> Advisory only. No artifacts or code were changed. Each recommendation is for a human (or the named
> agent) to act on if they choose. All numbers are measured read-only (chars ÷ 4 ≈ tokens).

## Token usage

The build/verify/security engines read each story's `context_pack.md` **instead of** the full
`business_logic.md` — this is the main lever, and it's currently healthy.

| Finding | Est. tokens now | Est. after | Recommendation (not applied) |
|---|---|---|---|
| `business_logic.md` loaded whole if a pack is missing | ~4,530 / story / stage | ~985 (avg pack) | Keep every in-flight story's `context_pack.md` fresh. **24/24 MVP stories have a pack** ✓ — packs save ~3.5k tok per story per stage (×3 stages: dev/verify/security). |
| 4 Wave-2 payments stories have **no pack** | ~4,530 fallback each | ~985 | Expected — they're `blocked_on: stack` (not yet `/sdlc-tech`'d). Generate packs when they're designed, else their build/verify falls back to the full domain doc. |
| Always-loaded design context: `business_logic.md` 18.1k + `prd.md` 11.0k + `service_mapping.md` 10.1k ≈ **9.8k tok** | ~9.8k / design-agent run | n/a | Design phase is **done**, so this no longer recurs. No action; if you re-open design, the packs already shield the build phase. |
| Service docs growing: `scheduling.md` 7.9k, `childcare.md` 7.7k, `notifications.md` 7.6k | loaded per-service by BA/Tech | — | Healthy for now; only the owning service's doc is loaded. Revisit if any exceeds ~12k chars. |
| `ux.md` present for **27/28** stories | — | — | One story lacks a `ux.md` — confirm before its FE build (FE binds to the UX delta). Minor. |

**Net:** the expensive build phase is already token-lean per story (~985-tok pack + the story's own
`tech.md` ~3–6k). No changes needed before build.

## Capacity

- **Assumptions (per human):** team = **1 full-stack dev**; cadence = **continuous flow** (pull stories, no fixed sprint).
- **Sizing:** relative points (1/2/3/5) from each story's `tech.md` complexity + golden-race load.

| Epic | Stories (pts) | Subtotal |
|---|---|---|
| identity | role_access_control **5**, mother_signup 3, mother_login 3, staff_accounts 2 | 13 |
| profiles | create 2, edit 2, reception_manage 2 | 6 |
| scheduling | book_appointment 3, cancel_reschedule 3, walk_in 2, service_catalog 1, providers_rooms 1 | 10 |
| childcare | checkin_assign **5**, child_release 3, metering 3, nanuna_dashboard 2 | 13 |
| billing | open_visit 3, close_visit 3, post_charges 2, void_line_item 2, cafe_retail_catalog 1 | 11 |
| notifications | booking_confirmation 3, receipt 2, email_verification 1 | 6 |
| **MVP total** | **24 stories** | **59 pts** (avg ~2.5) |

- **Throughput (solo, continuous):** a sustainable solo pace is ~3–5 pts/week → **MVP ≈ 12–20 weeks**
  of focused build. The two **5-pt stories** (`us_role_access_control`, `us_child_checkin_assign`)
  and the golden-race 3-pointers (`book_appointment`, `open_visit`, `close_visit`, `metering`,
  `cancel_reschedule`) dominate — budget the concurrency/parallel-transaction tests generously.
- **This pipeline compresses it:** with the autonomous `/sdlc-build` + `/sdlc-verify` engines doing
  the be/fe lanes, wall-clock is governed by agent runs + your review time, not human-days — expect
  materially faster than the solo-human band above.
- **Not in the 59 pts — the foundation:** the monorepo scaffold + Supabase project + Resend + CI is a
  one-time ~3–5 pt setup that must land **before story 1**. Budget it explicitly.

### Recommended build order (dependency-driven, from `docs/mvp_roadmap.md`)

1. **Scaffold + infra** (pnpm/Turborepo, Supabase, Resend, CI) — prerequisite, no story points.
2. **identity** — `us_role_access_control` first (the authz spine every other story installs), then signup/login/staff.
3. **profiles** → **scheduling ∥ childcare** → **billing** → **notifications** (events flow producers→consumers).
4. **Wave 2** (`epic_wallet_payments`) after `/sdlc-research` picks a GEL processor.

## Top recommendations

1. **Scaffold the foundation before any story** (human): the monorepo + Supabase + Resend + CI isn't in any story's scope but blocks all of them. ~3–5 pts, one time.
2. **Build `us_role_access_control` early** (build engine): it's the 5-pt authz spine — its guards + RLS templates are reused by every data story, so landing it first prevents rework across profiles/scheduling/childcare/billing.
3. **Keep context-pack discipline** (tech-architect): packs are saving ~3.5k tok/story/stage and all 24 MVP stories have one. Generate packs for the 4 Wave-2 stories when they're designed so build/verify don't fall back to the full `business_logic.md`.

---
*Changed nothing — advisory only. Not a board stage; no transitions emitted.*
