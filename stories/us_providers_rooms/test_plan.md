---
story_id: us_providers_rooms
layer: be
verdict: PASS
suite: 221 passed / 25 files (0 failures)
typecheck: clean
recovered_by: main-session (verify-engine subagent crashed on connection-close before writing this / merging; deterministic tail completed in the driver session per the standing manual-recovery approval)
---

# Verify — us_providers_rooms [be]

## Acceptance-coverage matrix (hard gate — every AC → ≥1 passing test)

| AC / EDGE | Test(s) | Status |
|---|---|---|
| AC-1 create provider (+audit `provider.created`) | `providers-rooms.test.ts` › ac1_creates an active row… audit; whitespace trim; RLS `ac1_reception_admin MAY insert` | ✓ |
| AC-2 create room (+audit `room.created`) | ac2_creates an active row (no category)… audit; whitespace trim; RLS `ac2_reception_admin MAY insert` | ✓ |
| AC-3 edit provider/room (+audit before/after) | ac3_updates name/category, before/after limited to changed fields; ac3_room updates; no-op writes nothing; edit-missing⇒NotFound; RLS `ac3_MAY update` | ✓ |
| AC-4 deactivate = soft-delete (never hard-delete, D-1) | ac4_deactivate sets active=false, row present, audit `.deactivated`; ac4_re-deactivate idempotent | ✓ |
| AC-5 deactivated not bookable, keeps history | ac5_status filter (active excludes / inactive includes / all both), resolves by id; ac5_mother MAY read providers+rooms | ✓ |
| AC-6 reactivate | ac6_reactivate sets active=true, audit `.reactivated`, reappears; ac6_re-activate idempotent | ✓ |
| EDGE-1 deactivate with future bookings = pure flag-flip, no cascade | edge1_deactivating provider/room leaves row intact, writes ONLY `.deactivated` (no cancel/cascade audit) | ✓ |
| EDGE-2 invalid category rejected, no row | edge2_category outside {hair,nail,facial,wellness} fails Zod; edge2_DB enum rejects (defence in depth) | ✓ |
| EDGE-3 duplicate names allowed (distinct by id) | edge3_two providers / two rooms with same name ⇒ distinct id rows, no unique collision | ✓ |
| EDGE-4 blank/missing name rejected | edge4_blank/missing provider+room name fails Zod; edge4_DB CHECK rejects blank (defence in depth) | ✓ |

## Additional coverage (beyond ACs)
- **Authz (§3):** RLS backstop — mother INSERT denied, mother UPDATE changes ZERO rows (USING hides row); operator read/write allowed.
- **Idempotency:** re-deactivate / re-reactivate write no duplicate audit.
- **Concurrency:** two parallel deactivates of the same provider ⇒ exactly one `provider.deactivated` audit, active=false.
- **NotFound:** deactivate/reactivate a missing id ⇒ NotFound, no audit.
- **DTO:** empty update patch rejected (at least one field required).

## Diff review (semantic, beyond tests)
- Delete = deactivate enforced (no hard-delete path; no DELETE RLS policy) — matches D-1.
- Audit written in the same transaction as the mutation (`audit_log` shape consistent with the codebase).
- No unique constraint on `name` (EDGE-3 by design); `active` indexes present for list filtering.
- Global reference tables — no tenant scoping applicable (operator-role boundary only), consistent with `services`.
- No golden-race seam in this story (resource rows only; availability math is owned by the booking stories).

## Run results
- **Full api suite: 221 passed / 25 files, 0 failures** (run serialized to avoid shared-dev-DB pooler exhaustion; `DB_POOL_MAX=8`). Duration 395s.
- **Typecheck: clean** (`tsc --noEmit`).
- **CI (PR #57): green** — `typecheck · build` pass, Vercel pass.

## Verdict
**PASS.** All 6 ACs + 4 EDGE cases map to passing tests; no uncovered AC/EDGE; no blocking diff findings. Merge be PR #57; hand off to fe lane (`set_lane(fe)` + `advance(test→dev)`).

---

# Verify — us_providers_rooms [fe]

<!-- layer: fe | verdict: PASS | PR #59 (feat/fe_us_providers_rooms) | issue #18 -->
<!-- suite: unit 174 passed / 13 files (22 in resources_client) · e2e 18 passed · typecheck clean -->

## Acceptance-coverage matrix (hard gate — every AC → ≥1 passing FE test)

The FE layer verifies the UI contract against the MERGED backend surface (PR #57): the 5 Flat
Screens, all required UI states, request/response mapping, i18n lookups, tokens, a11y. `AUDIT_LOG`
before/after (AC-1/2/3/4/6) and booking-time availability exclusion (AC-5) are backend concerns,
covered in the be lane; they have no FE surface by contract (correct scoping, not a gap).

| AC / EDGE | FE test(s) | Status |
|---|---|---|
| AC-1 create provider (name + category) | e2e `providers/new › ac1_creates_provider_sending_name_and_category` (POST body `{name,category}`, success confirmation); unit `submitCreateProvider › ac1_posts_name_and_category_and_maps_created`, `validateProviderForm › ac1_accepts_a_fully_valid_provider`, `toProviderPayload › ac1_trims…` | ✓ |
| AC-2 create room (name only, no category) | e2e `rooms/new › ac2_creates_room_sending_name_only` (POST body `{name}`), `Rooms tab › ac2_tab_switch_shows_rooms_without_category_column`; unit `submitCreateRoom › ac2_posts_name_only`, `validateRoomForm › ac2_accepts_a_valid_room` | ✓ |
| AC-3 edit provider/room | e2e `edit › ac3_provider_seeds_from_list_and_patches` (seeds name/category, PATCH body), `ac3_room_seeds_from_list_and_patches_name`; unit `submitUpdateProvider › ac3_patches`, `submitUpdateRoom › ac3_patches_room_name` | ✓ |
| AC-4 deactivate = soft-delete (DELETE + confirm) | e2e `ac4_deactivate_confirms_then_soft_deletes_and_reloads`, `ac4_deactivate_room_confirms_and_soft_deletes` (confirm dialog → DELETE → list reloads), `ac4_filter_inactive_requests_inactive_set_and_excludes_active`; unit `submitDeactivateProvider/Room › ac4_deletes_soft` (method=DELETE) | ✓ |
| AC-5 deactivated not bookable, keeps history (FE = active/inactive filter list semantics) | e2e `ac4_filter_inactive…` (inactive filter requests `status=inactive`, excludes active row); unit `listProviders`/`listRooms` forward the `status` filter | ✓ (booking-time exclusion = OOS-4, be lane) |
| AC-6 reactivate | e2e `ac6_reactivate_posts_activate_and_reloads` (POST :id/activate); unit `submitReactivateProvider/Room › ac6_posts_activate` (URL + method=POST) | ✓ |
| EDGE-1 deactivate with future bookings (no cascade) | e2e `ac4_deactivate_confirms…` asserts the dialog warns future bookings "stay booked" (static copy — live count is OOS-4, accepted deviation #1) | ✓ |
| EDGE-2 invalid provider category rejected | e2e `edge2_category_select_offers_only_the_four_enum_values` (select offers only `["", hair, nail, facial, wellness]`); unit `validateProviderForm › edge2_requires_a_category_from_the_enum` (empty + off-enum rejected) | ✓ |
| EDGE-3 duplicate display name allowed | unit `validateProviderForm › edge3_duplicate_display_name_is_allowed`, `validateRoomForm › edge3_duplicate_room_name_is_allowed` (no client uniqueness check) | ✓ |
| EDGE-4 blank/missing name rejected | e2e `edge4_blank_name_is_rejected_client_side_no_request`, `edge4_blank_room_name_is_rejected_client_side` (no POST fires); unit `validateProviderForm`/`validateRoomForm › edge4_requires_a_non_empty_name` | ✓ |

## Flat-screen + UI-state coverage

| Flat Screen | Screen present | loading | empty | error+retry | success |
|---|---|---|---|---|---|
| Providers list + active/inactive filter | ✓ `resource-console.tsx` ProvidersPanel | ✓ `resources.providers.loading` (role=status) | ✓ `empty_state_when_no_providers` (per-filter empty keys) | ✓ `error_state_offers_retry_then_recovers` (role=alert + Try again) | ✓ populated table |
| Create / edit provider | ✓ create + edit forms | ✓ edit `loading` phase | n/a | ✓ serverError panel + edit error+retry; edit `not_found` (`provider_not_found_when_id_absent_from_list`) | ✓ "Provider created" / "Provider updated" |
| Rooms list + active/inactive filter | ✓ RoomsPanel | ✓ `resources.rooms.loading` | ✓ `empty_state_when_no_rooms` | ✓ same retry pattern | ✓ populated table |
| Create / edit room | ✓ create + edit forms | ✓ edit loading | n/a | ✓ serverError + not_found | ✓ "Room created" / "Room updated" |
| Deactivate confirmation | ✓ `DeactivateConfirm` (role=dialog, aria-modal, autoFocus Cancel) | working state (aria-busy) | n/a | row-level error (role=alert) | list reloads on confirm |

## Diff review (semantic — contract / correctness / UI-state / i18n / a11y)

- **Contract conformance:** `lib/scheduling/resources.ts` mirrors the merged backend surface exactly —
  `GET ?status=active|inactive|all`, `POST`, `PATCH /:id`, `DELETE /:id` (soft), `POST /:id/activate`;
  providers send `{name,category}`, rooms send `{name}` only (AC-2). Read models match `Provider`/`Room`.
  Category enum `{hair,nail,facial,wellness}` matches (D-2). No blocking drift.
- **Route guard (operator-only):** all reads/writes route through `authzFetch`; a 403 redirects to `/403`
  and resource data is never painted (e2e `non_operator_403_redirects_and_never_paints`). Matches the
  merged us_service_catalog/us_staff precedent (client-side authzFetch gate; backend RolesGuard + RLS
  are authoritative). No server-only page guard, consistent with precedent — not a defect.
- **EDGE-3 correctness:** no client-side uniqueness check on `name` — duplicates allowed by design.
- **i18n:** every user-visible string resolves via `t(...)` against the `resources.*` catalog;
  **ka + en parity confirmed — 86 keys each, zero orphans in either locale.** Forms render the ka
  subtitle via `DEFAULT_LOCALE`. Console fixes locale to `t("en", …)` — this is the established console
  precedent (services/staff/children all do the same); strings still come from i18n lookups, not literals.
  No hardcoded user-facing literals found.
- **Tokens:** no raw hex anywhere in the resources files (grep clean); all colour/spacing via
  `var(--…)` Coral Crush tokens.
- **a11y:** `role=tablist`/`tab`/`tabpanel` with arrow-key nav and roving tabindex; real `<table>` with
  `scope=col` headers; labelled filter `<select>`; confirm dialog `role=dialog` + `aria-modal` + labelled
  heading + Cancel `autoFocus` (destructive default); row action buttons carry `aria-label` with the
  resource name; error panels `role=alert`, status/empty `role=status`; form fields labelled with
  aria-invalid/describedby. Spot-checked in e2e via role/name selectors throughout.

### Accepted deviations (per verify brief — not defects)
1. **EDGE-1 static warning:** the deactivate dialog shows a static "future bookings stay booked"
   warning rather than a live count; the merged backend DELETE returns no bookings count (booking
   availability is OOS-4 — no contract). Accepted.
2. **Edit seeds from list:** the edit forms load via `listProviders/listRooms({status:'all'})` and find
   the row by id (no GET-by-id on the backend), mirroring the us_service_catalog precedent. Accepted.

**Blocking findings: 0. Advisory findings: 0.**

## Run results
- **Unit (`pnpm --filter @nanuna/web test`): 174 passed / 13 files, 0 failures** (22 in
  `resources_client.test.ts`). Duration 710ms.
- **e2e (`pnpm --filter @nanuna/web run e2e catalog_resources`): 18 passed, 0 failures.** Duration 14.0s.
- **Typecheck (`pnpm --filter @nanuna/web run typecheck` = `tsc --noEmit`): clean.**

## Gaps filled
None — the build-engine's tests already covered every AC and EDGE with passing unit + e2e cases. No
tests added or modified.

## Verdict
**PASS.** All 6 ACs + 4 EDGE cases map to passing FE tests; all 5 Flat Screens present with
loading/empty/error/success states covered; operator-only route guard verified; i18n ka+en parity
(86/86) via lookups; Coral Crush tokens only (no raw hex); a11y roles/names in place. No uncovered
AC/EDGE; no blocking diff findings. `sensitivity: false` → merge fe PR #59 and `advance(test→done)`
(no security stage).
