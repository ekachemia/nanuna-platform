---
story_id: us_staff_accounts
reviewer: design-critic
reviewed_at: 2026-06-26
verdict: pass
blocking_findings: 0
advisory_findings: 2
sensitivity_confirmed: true
---

# Independent design review — Staff account provisioning

Re-review of the amended design after the prior `block` on F-1 (last-admin cross-demotion race).

## Traceability

| spec item | Addressed in design | Test Charter scenario | Verdict |
|---|---|---|---|
| AC-1 (admin provisions staff, no admin-typed password, audit created) | yes — §Create staff steps 1–3; Invariants | yes — Happy path "Admin creates reception_admin/nanuna ⇒ invite, audit staff.account_created" | ok |
| AC-2 (invitee sets own password before first use, audit) | yes — §Invite acceptance / set-password; D-2 | yes — Happy path "Invitee sets ≥8 password ⇒ account usable, audit staff.password_set"; boundary 8 vs 7 chars | ok |
| AC-3 (only admin may create/change role; non-admin refused + audited) | yes — §Authorization (AdminGuard, delegated to us_role_access_control); D-4 | yes — Failure modes "reception_admin/nanuna/mother ⇒ 403 by AdminGuard, denied attempt audited" | ok |
| AC-4 (admin changes role between operator roles, audit before/after) | yes — §Change role steps 1–3; ChangeRoleResult `{from,to}` | yes — Happy path "Admin changes reception_admin→nanuna ⇒ role + app_metadata updated, audit before/after" | ok |
| EDGE-1 (duplicate email rejected, case-insensitive, no second row) | yes — §Create step 1 + unique index backstop | yes — Failure modes "email already in USERS ⇒ email_in_use, no second row"; Boundary case/whitespace | ok |
| EDGE-2 (invalid/mother role rejected) | yes — Zod `z.enum(['reception_admin','nanuna'])` on create + change | yes — Failure modes "create/change requesting mother/admin/unknown ⇒ rejected, no change" | ok |
| EDGE-3 (invite link expired/used; re-issue) | yes — §Invite acceptance (expired ⇒ unusable, re-issue rotates token) | yes — Boundary "Re-issue invite ⇒ fresh token"; Failure "expired/used ⇒ invite_expired_or_used" | ok |
| EDGE-4 (guard against removing the last admin) | **yes — now locks the whole admin SET before count+demote (D-5)** | **yes — mandatory cross-demotion (A↔B) parallel-transaction test asserts ≥1 admin always remains** | **ok — F-1 closed** |

All ACs (1–4) and EDGEs (1–4) are addressed in the design and covered by a Test Charter scenario.

## Findings

### F-1 (CLOSED) — Last-admin guard now serializes the cross-demotion race
The prior blocking finding: locking only the *target* row failed the cross-demotion race (A demotes B
while B demotes A lock different rows under READ COMMITTED, both read count=2, both commit → zero
admins). **Verified fixed.** The change-role transaction now first executes
`SELECT id FROM public.users WHERE role = 'admin' FOR UPDATE` (§Change role step 1; Invariants
line ~145; D-5), which takes row locks on **every** current admin row before counting and demoting.
Two concurrent admin-touching demotions therefore contend on overlapping locks: the second blocks
until the first commits, then re-reads the now-reduced set and is rejected with
`last_admin_protected`. The invariant ("never reach zero admins") is enforced on the admin *set*, not
one arbitrary row. The mandatory cross-demotion test (Test Charter, Boundary/edge cases) seeds exactly
two admins A and B, runs two real concurrent transactions (A→operator ∥ B→operator), and asserts
`count(role='admin') ≥ 1` after both settle — exactly one commits, the other is rejected. This is the
correct golden-race coverage and exercises the A↔B case, not two demotions of the same target. The
listed acceptable alternative (SERIALIZABLE + retry, as in `us_mother_login`) is also sound and kept
on record. F-1 is resolved.

### F-2 (advisory · schema) — Enum `ADD VALUE 'admin'` must commit before migrations that reference it
`ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'admin'` (Migration step 1, RISK-1) is forward-only and
cannot run inside a transaction block on some PG versions. Steps 2–3 (the partial index
`WHERE role='admin'` and the admin RLS policy) both reference the new value, so the enum add must be
its own standalone migration that commits ahead of them. The design documents this as step 1 with
`IF NOT EXISTS` and a type-rebuild rollback; confirm at build time that step 1 ships as a dedicated
migration committing before steps 2–3. Not blocking.
**Suggested fix:** keep the enum `ADD VALUE` in its own migration file, ordered before the partial
index and the admin RLS policy. **Ref:** Migration steps 1–3 / RISK-1

### F-3 (advisory · bootstrap) — Initial-`admin` provenance is out of this story
`admin` is "provisioned out-of-band/seeded, not by this flow" (Invariants), and no story in the batch
mints the first `admin`. Acceptable as a bootstrap concern, but a deploy that ships the
staff-management surface with zero admins would make the EDGE-4 floor vacuously satisfied and lock out
provisioning. Record the initial-admin seed/elevation as a dependency, and have the EDGE-4 test assert
the floor against a known seeded admin (the cross-demotion test already seeds two admins, which covers
this for the test). Not blocking; coordinate with the seed/bootstrap step.
**Suggested fix:** add a DEP noting the initial-admin seed/manual elevation. **Ref:** §3 / D-1

## Verdict
pass — 0 blocking findings, 2 advisory. The prior blocking F-1 (last-admin cross-demotion race) is
closed: the guard now locks the whole admin set with `SELECT id … WHERE role='admin' FOR UPDATE`
before counting and demoting, so concurrent cross-demotions serialize and the org can never reach zero
admins, and the mandatory A↔B parallel-transaction test asserts the floor. The create/role-change
contract, audit (before/after), email uniqueness (EDGE-1), role restriction (EDGE-2), invite lifecycle
(EDGE-3), and AdminGuard delegation remain sound; `sensitivity: true` is correct (authz/credentials/
PII). No new blocking issue introduced. Advancing to dev.
