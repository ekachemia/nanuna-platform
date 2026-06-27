---
story_id: us_child_release
services: [childcare]
services_read: [profiles, billing, identity]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§3 Roles & multi-tenancy", "§7 Child custody", "§8 Metered childcare", "§10 Settlement (close block)", "§M Entities", "§M+2 Audit", "§M+3.3 Custody integrity", "§M+3.5 Mother-only release"]
---

# Context Pack — us_child_release

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: childcare

### Relevant Entities
- **`custody_records`** (existing, from us_child_checkin_assign) — transitioned here `in_care → released`, stamps `check_out_at`. The authoritative `check_out_at` is what §8 metering reads.
- **`custody_release_tokens`** (this story creates it) — mother app-confirm PIN/QR.
  - `id`, `child_id` FK→children, `mother_id` FK→users (the §M+3.5 binding), `code_hash` (raw PIN never stored), `expires_at` (TTL, env `RELEASE_TOKEN_TTL_SEC` default 300s), `consumed_at` (single-use), `created_at`.
- **`audit_log`** (shared, §M+2) — write `childcare.custody.released` on success **and** `childcare.custody.release_refused` on refusal.

### The mother-only release rule (§M+3.5)
- Release authorizes **only** on a token where `token.child_id = custody.child_id` **AND** `token.mother_id = custody.mother_id` **AND** unexpired **AND** unconsumed. Any other path is refused (AC-3). No operator override in v1 (D-4).
- Refusals are **neutral and non-disclosing** (never reveal the PIN, the mother's identity, or which check failed) and are audited (EDGE-1, D-5).

### The idempotent transition (§M+3.3)
- `UPDATE custody_records SET status='released', check_out_at=now() WHERE id=$1 AND status='in_care'`. `rowCount=0` ⇒ neutral `already_released` (EDGE-2 loser / EDGE-3). Exactly one check-out per check-in → no double metering.

### Relevant Workflows (§7, Flow 2)
- One DB transaction: resolve the `in_care` record → verify+consume token → guarded transition → audit → emit `childcare.custody.released`.
- The emitted event triggers `us_childcare_metering` (computes minutes/line item exactly once, §M+3.4). **This story does no money math** (OOS-2).
- One child per call; other `in_care` children untouched (AC-5).
- Release is the precondition that lets the visit close (§10, us_close_visit) — but close itself is OOS-3.

### Invariants That Apply
- Child released only to the registered mother via a bound, single-use, TTL token (§M+3.5).
- Idempotent guarded transition; exactly one `check_out_at` per record (§M+3.3).
- Token hashed at rest; raw PIN never logged/audited (§M+2 redaction).
- Every release **and refusal** audited as a safety event (§M+2).
- Releasing one child never touches another (AC-5).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| childcare → identity | `users` | read/auth | resolve mother + operator; role from JWT (§3) |
| childcare → billing | (none direct) | — | close-block on `in_care` is read by billing's us_close_visit (§10); not called here |
| childcare → us_childcare_metering | `childcare.custody.released` | in-process event | triggers exactly-once metering (§M+3.4); this story emits, does not compute |
| mother app → childcare | token issuance (OOS-4) | upstream producer | this story validates/consumes; tests insert token rows directly |
