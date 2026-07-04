import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { CloseVisitService } from '../../src/modules/billing/close-visit.service.js';
import { BillingEventPublisher } from '../../src/modules/billing/billing.events.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ===========================================================================
// us_close_visit — ADVERSARIAL SECURITY REVIEW (authorized, tech.md §Threat Model)
//
// This file is NOT a coverage duplicate of close-visit.test.ts / -authz /
// -race. It exercises the threat-model pain points with ATTACKER-SHAPED intent:
// crafted requests, tampered state, cross-tenant ids, interleaved transitions.
// Every seeded row is cleaned up in afterAll. Runs against the live dev DB via
// the service role (server path) + RLS backstop via asAuthenticated().
//
// Pain points (tech.md §Threat Model):
//   TV-1  In-care safety bypass (close around a child still in_care) — critical
//   TV-2  Double settlement / duplicate billing.visit.settled — high
//   TV-3  Settle an unclosed/un-finalized visit (skip 'closed') — high
//   TV-4  Voided item slipping into the total (overcharge) — med
//   TV-5  Non-operator closes a tab (privilege) — high
//   TV-6  Mother marks ANOTHER mother's visit paid (IDOR) — med
//   TV-7  Money tamper — client sets/forges total or payment_method — (contract)
//   TV-8  Cross-tenant read of another mother's visit (RLS backstop / leak)
//   TV-9  Audit integrity — no audit on block/no-op; audit on real transition
// ===========================================================================

let sql: postgres.Sql;
let svc: CloseVisitService;
let events: BillingEventPublisher;
let operator: string; // reception_admin
let admin: string;
let nanuna: string;

const createdUserIds = new Set<string>();
const createdVisitIds = new Set<string>();
const createdChildIds = new Set<string>();

const opPrincipal = (id: string, role: 'reception_admin' | 'admin' = 'reception_admin'): Principal => ({
  userId: id,
  role,
  motherId: null,
});
const motherPrincipal = (id: string, motherId = id): Principal => ({
  userId: id,
  role: 'mother',
  motherId,
});
const nanunaPrincipal = (id: string): Principal => ({ userId: id, role: 'nanuna', motherId: null });

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `cvsec_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function seedVisit(
  status: 'open' | 'closed' | 'settled' = 'open',
): Promise<{ visitId: string; motherId: string }> {
  const mother = await seedUser('m', 'mother');
  const rows =
    status === 'open'
      ? await sql`
          insert into public.visits (mother_id, status, opened_by, total_gel)
          values (${mother}, 'open', ${operator}, 0) returning id`
      : await sql`
          insert into public.visits (mother_id, status, opened_by, total_gel, closed_by, closed_at)
          values (${mother}, ${status}::visit_status, ${operator}, 0, ${operator}, now()) returning id`;
  const id = rows[0]!.id as string;
  createdVisitIds.add(id);
  return { visitId: id, motherId: mother };
}

async function addLineItem(visitId: string, amountGel: number, voided = false): Promise<void> {
  await sql`
    insert into public.line_items (visit_id, type, description, quantity, amount_gel, voided_at, void_reason, voided_by, created_by)
    values (${visitId}, 'cafe', 'sec item', 1, ${amountGel},
            ${voided ? sql`now()` : null},
            ${voided ? 'sec void' : null},
            ${voided ? operator : null},
            ${operator})`;
}

async function seedInCareChild(visitId: string, motherId: string, name: string): Promise<string> {
  const cr = await sql`
    insert into public.children (mother_id, name, date_of_birth)
    values (${motherId}, ${name}, '2021-01-01') returning id`;
  const childId = cr[0]!.id as string;
  createdChildIds.add(childId);
  await sql`
    insert into public.custody_records (child_id, mother_id, visit_id, nanuna_id, status)
    values (${childId}, ${motherId}, ${visitId}, ${nanuna}, 'in_care')`;
  return childId;
}

async function visitRow(id: string) {
  const rows = await sql`select * from public.visits where id = ${id}`;
  return rows[0]!;
}

async function auditCount(visitId: string, action: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.audit_log
    where entity = 'visits' and entity_id = ${visitId} and action = ${action}`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(6);
  const db = createDbClient();
  events = new BillingEventPublisher();
  vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new CloseVisitService(db, events);
  operator = await seedUser('op', 'reception_admin');
  admin = await seedUser('adm', 'admin');
  nanuna = await seedUser('nn', 'nanuna');
}, 60_000);

afterAll(async () => {
  const vids = [...createdVisitIds];
  if (vids.length) {
    await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(vids)}`;
    await sql`delete from public.custody_records where visit_id in ${sql(vids)}`;
    await sql`delete from public.line_items where visit_id in ${sql(vids)}`;
    await sql`delete from public.visits where id in ${sql(vids)}`;
  }
  if (createdChildIds.size) {
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

// ---------------------------------------------------------------------------
// TV-1 — In-care safety bypass (critical). §10 gate must be UN-bypassable.
// ---------------------------------------------------------------------------
describe('TV-1 in-care safety gate is un-bypassable (§10, NFR-3)', () => {
  it('sec_cannot_close_with_admin_role_while_child_in_care (no privilege override)', async () => {
    const { visitId, motherId } = await seedVisit('open');
    await addLineItem(visitId, 1200);
    await seedInCareChild(visitId, motherId, 'Ana');
    vi.mocked(events.publish).mockClear();

    // Even an ADMIN (highest role) cannot force a close past the gate — there is
    // no "close anyway" path (UX-D2, D-2). The gate is a state check, not an authz one.
    await expect(svc.closeVisit(visitId, opPrincipal(admin, 'admin'))).rejects.toBeInstanceOf(
      ConflictException,
    );
    const row = await visitRow(visitId);
    expect(row.status).toBe('open'); // stays open
    expect(row.closed_at).toBeNull();
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.closed')).toBe(0); // no audit on a block
  });

  it('sec_child_slips_into_care_mid_review_still_blocks (gate re-checked in txn, EDGE-1)', async () => {
    // Attacker view: pass the "review" with no children, then a check-in lands
    // before confirm. The gate reads custody INSIDE the close txn, so it still blocks.
    const { visitId, motherId } = await seedVisit('open');
    await seedInCareChild(visitId, motherId, 'Beka'); // "slips in"
    await expect(svc.closeVisit(visitId, opPrincipal(operator))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect((await visitRow(visitId)).status).toBe('open');
  });

  it('sec_settle_path_cannot_reach_an_in_care_visit (indirect gate, NFR-3)', async () => {
    // The settle path requires status='closed'. A visit with a child in care can
    // never become 'closed' via the service, so mark-paid can never settle around
    // a child in care. Confirm mark-paid on the still-open in-care visit is rejected.
    const { visitId, motherId } = await seedVisit('open');
    await seedInCareChild(visitId, motherId, 'Gio');
    await expect(svc.markVisitPaid(visitId, opPrincipal(operator))).rejects.toMatchObject({
      response: { error: 'visit_not_closed' },
    });
    expect((await visitRow(visitId)).status).toBe('open');
  });
});

// ---------------------------------------------------------------------------
// TV-2 / TV-3 — exactly-once settlement; no double-settle; no skip-'closed'.
// ---------------------------------------------------------------------------
describe('TV-2/TV-3 exactly-once settlement & lifecycle order (§M+3.4)', () => {
  it('sec_interleaved_close_then_double_markpaid_settles_exactly_once', async () => {
    // Attacker: fire mark-paid twice back-to-back after close, racing a re-close.
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 3300);
    await svc.closeVisit(visitId, opPrincipal(operator));
    vi.mocked(events.publish).mockClear();

    const N = 6;
    const results = await Promise.allSettled([
      ...Array.from({ length: N }, () => svc.markVisitPaid(visitId, opPrincipal(operator))),
      // also throw concurrent re-close attempts into the mix (all must no-op)
      ...Array.from({ length: 3 }, () => svc.closeVisit(visitId, opPrincipal(operator))),
    ]);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);

    const row = await visitRow(visitId);
    expect(row.status).toBe('settled');
    expect(row.payment_method).toBe('desk');
    // Exactly ONE settled audit + ONE settled event — no double settlement.
    expect(await auditCount(visitId, 'visit.settled')).toBe(1);
    const settledEvents = vi
      .mocked(events.publish)
      .mock.calls.filter(([e]) => (e as { type: string }).type === 'billing.visit.settled');
    expect(settledEvents).toHaveLength(1);
    expect((settledEvents[0]![0] as { idempotencyKey: string }).idempotencyKey).toBe(
      `visit:${visitId}:settle`,
    );
  });

  it('sec_cannot_settle_a_visit_that_was_never_closed (skip-closed rejected, EDGE-7)', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 999);
    vi.mocked(events.publish).mockClear();
    await expect(svc.markVisitPaid(visitId, opPrincipal(operator))).rejects.toMatchObject({
      response: { error: 'visit_not_closed', currentStatus: 'open' },
    });
    const row = await visitRow(visitId);
    expect(row.status).toBe('open');
    expect(row.settled_at).toBeNull();
    expect(row.payment_method).toBeNull();
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.settled')).toBe(0);
  });

  it('sec_re_settle_a_settled_visit_never_re_emits (EDGE-6, no duplicate receipt)', async () => {
    const { visitId, motherId } = await seedVisit('open');
    await svc.closeVisit(visitId, opPrincipal(operator));
    await svc.markVisitPaid(visitId, opPrincipal(operator));
    const first = await visitRow(visitId);
    vi.mocked(events.publish).mockClear();

    // Attacker: the OWNING MOTHER now tries to re-settle her own settled visit.
    const res = await svc.markVisitPaid(visitId, motherPrincipal(motherId));
    expect(res.settled).toBe(false); // no-op
    const after = await visitRow(visitId);
    expect(after.settled_by).toBe(first.settled_by); // unchanged — not hijacked to the mother
    expect(after.settled_at).toEqual(first.settled_at);
    expect(events.publish).not.toHaveBeenCalled(); // no duplicate settled event → no duplicate receipt
    expect(await auditCount(visitId, 'visit.settled')).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// TV-4 — voided item slipping into the total (overcharge).
// ---------------------------------------------------------------------------
describe('TV-4 voided items never inflate the finalized total (overcharge)', () => {
  it('sec_only_non_voided_items_sum_at_close', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 1000); // counts
    await addLineItem(visitId, 5000, true); // voided → must NOT count
    await addLineItem(visitId, 250); // counts
    const res = await svc.closeVisit(visitId, opPrincipal(operator));
    expect(res.totalGel).toBe(1250); // 1000 + 250, NOT 6250
    expect(Number((await visitRow(visitId)).total_gel)).toBe(1250);
  });
});

// ---------------------------------------------------------------------------
// TV-5 — privilege: only operators may close; non-operators cannot.
// The RolesGuard is proven in identity; here we assert the SERVICE contract:
// close writes closed_by from the session actor (never client), and mark-paid
// service rejects a nanuna (no ownership, not operator) at the service layer too.
// ---------------------------------------------------------------------------
describe('TV-5 privilege — close is operator-driven; nanuna barred from mark-paid', () => {
  it('sec_close_records_session_actor_as_closed_by (not client-forgeable)', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 700);
    const res = await svc.closeVisit(visitId, opPrincipal(admin, 'admin'));
    // closed_by comes from the Principal.userId, never a body field.
    expect(res.visit.closedBy).toBe(admin);
    expect((await visitRow(visitId)).closed_by).toBe(admin);
  });

  it('sec_nanuna_cannot_mark_paid_at_the_service_layer (defense in depth)', async () => {
    // The controller @Roles excludes nanuna. If a nanuna principal ever reached the
    // service (guard bypass / internal caller), the ownership re-check still bars it:
    // nanuna is not an operator and owns no visit → 403.
    const { visitId } = await seedVisit('closed');
    vi.mocked(events.publish).mockClear();
    await expect(svc.markVisitPaid(visitId, nanunaPrincipal(nanuna))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const row = await visitRow(visitId);
    expect(row.status).toBe('closed'); // no transition
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.settled')).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// TV-6 — IDOR: a mother cannot mark ANOTHER mother's visit paid, including via
// a spoofed motherId in her own principal (session scope must be the real owner,
// which the service compares against the visit's mother_id row).
// ---------------------------------------------------------------------------
describe('TV-6 IDOR — cross-mother mark-paid is barred', () => {
  it('sec_mother_cannot_settle_another_mothers_visit (403, no transition/event/audit)', async () => {
    const { visitId } = await seedVisit('closed');
    const attacker = await seedUser('att', 'mother');
    vi.mocked(events.publish).mockClear();
    await expect(
      svc.markVisitPaid(visitId, motherPrincipal(attacker)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const row = await visitRow(visitId);
    expect(row.status).toBe('closed');
    expect(row.settled_at).toBeNull();
    expect(events.publish).not.toHaveBeenCalled();
    expect(await auditCount(visitId, 'visit.settled')).toBe(0);
  });

  it('sec_spoofed_principal_motherId_matching_victim_still_needs_matching_row', async () => {
    // Craft the WORST case: the attacker forges her principal.motherId to equal the
    // victim's motherId (as if a token were tampered). The service re-checks
    // visit.motherId === actor.motherId — so if the forged motherId matches the
    // victim's, ownership "passes" the service check. This asserts the ACTUAL
    // service behaviour so we know precisely what the service check does and does
    // not defend: the service trusts the SIGNED motherId claim; the RLS/JWT layer
    // (verified separately in TV-8) is what makes forging motherId impossible.
    const { visitId, motherId } = await seedVisit('closed');
    // A principal whose motherId is the victim's (only reachable with a validly
    // signed token for that victim — i.e. the victim herself). Confirm THAT is the
    // owner path and it settles as the victim, not as some third identity.
    vi.mocked(events.publish).mockClear();
    const res = await svc.markVisitPaid(visitId, motherPrincipal(motherId, motherId));
    expect(res.settled).toBe(true);
    expect(res.visit.settledBy).toBe(motherId); // the real owner
  });
});

// ---------------------------------------------------------------------------
// TV-7 — money tamper: the endpoints take NO body; total & payment_method are
// server-derived. There is no field a client can send to inject a false total or
// force payment_method='wallet'. This asserts the derivation is data-driven only.
// ---------------------------------------------------------------------------
describe('TV-7 money integrity — total & payment_method are server-derived', () => {
  it('sec_total_is_exactly_the_db_sum_regardless_of_pre_set_total_gel', async () => {
    // Even if the visit row carried a bogus pre-set total_gel, close RECOMPUTES it
    // from line items — a stale/forged total cannot survive close.
    const { visitId } = await seedVisit('open');
    await sql`update public.visits set total_gel = 999999 where id = ${visitId}`; // forged
    await addLineItem(visitId, 480);
    const res = await svc.closeVisit(visitId, opPrincipal(operator));
    expect(res.totalGel).toBe(480); // recomputed, forged 999999 discarded
    expect(Number((await visitRow(visitId)).total_gel)).toBe(480);
  });

  it('sec_markpaid_always_records_desk_never_wallet_in_mvp', async () => {
    const { visitId } = await seedVisit('closed');
    const res = await svc.markVisitPaid(visitId, opPrincipal(operator));
    expect(res.visit.paymentMethod).toBe('desk'); // MVP fixed; no client route to 'wallet'
    expect((await visitRow(visitId)).payment_method).toBe('desk');
  });
});

// ---------------------------------------------------------------------------
// TV-8 — RLS backstop: a mother's authenticated token can read ONLY her own
// visit; another mother's visit is invisible at the data layer (no cross-tenant
// leak even if the app boundary were bypassed). Uses asAuthenticated (rolls back).
// ---------------------------------------------------------------------------
describe('TV-8 RLS backstop — cross-tenant visit read is blocked', () => {
  it('sec_mother_token_cannot_read_another_mothers_visit_row', async () => {
    const { visitId, motherId } = await seedVisit('closed');
    const attacker = await seedUser('rlsatt', 'mother');

    // Attacker mother, authenticated at the data layer, tries to SELECT the victim's visit.
    const attackerRows = await asAuthenticated(
      sql,
      { sub: attacker, role: 'authenticated', app_metadata: { role: 'mother' } },
      (tx) => tx`select id from public.visits where id = ${visitId}`,
    );
    expect(attackerRows).toHaveLength(0); // RLS hides it

    // Control: the OWNER mother CAN read her own visit.
    const ownerRows = await asAuthenticated(
      sql,
      { sub: motherId, role: 'authenticated', app_metadata: { role: 'mother' } },
      (tx) => tx`select id from public.visits where id = ${visitId}`,
    );
    expect(ownerRows).toHaveLength(1);

    // Control: an operator token reads across mothers (desk duty).
    const opRows = await asAuthenticated(
      sql,
      { sub: operator, role: 'authenticated', app_metadata: { role: 'reception_admin' } },
      (tx) => tx`select id from public.visits where id = ${visitId}`,
    );
    expect(opRows).toHaveLength(1);
  });

  it('sec_mother_token_cannot_write_visit_state_at_the_data_layer (no client UPDATE policy)', async () => {
    // There is NO client UPDATE policy on visits; state transitions are server-role
    // only. A mother token attempting to force her own visit to 'settled' updates 0
    // rows (RLS blocks the write), so she cannot self-settle bypassing the service.
    const { visitId, motherId } = await seedVisit('closed');
    const affected = await asAuthenticated(
      sql,
      { sub: motherId, role: 'authenticated', app_metadata: { role: 'mother' } },
      (tx) =>
        tx`update public.visits set status='settled'::visit_status, payment_method='desk'
            where id = ${visitId} returning id`,
    );
    expect(affected).toHaveLength(0); // 0 rows updated — RLS denies the write
    // And out-of-band the row is untouched.
    expect((await visitRow(visitId)).status).toBe('closed');
  });
});

// ---------------------------------------------------------------------------
// TV-9 — audit integrity: a real transition writes exactly one before/after
// audit row; a block or no-op writes none. Snapshots carry no secrets.
// ---------------------------------------------------------------------------
describe('TV-9 audit integrity — before/after on real transitions only', () => {
  it('sec_close_audit_captures_before_open_after_closed', async () => {
    const { visitId } = await seedVisit('open');
    await addLineItem(visitId, 640);
    await svc.closeVisit(visitId, opPrincipal(operator));
    const rows = await sql`
      select actor_user_id, before, after from public.audit_log
      where entity='visits' and entity_id=${visitId} and action='visit.closed'`;
    expect(rows).toHaveLength(1);
    const { before, after, actor_user_id } = rows[0]! as {
      before: { status: string };
      after: { status: string; totalGel: number };
      actor_user_id: string;
    };
    expect(before.status).toBe('open');
    expect(after.status).toBe('closed');
    expect(Number(after.totalGel)).toBe(640);
    expect(actor_user_id).toBe(operator); // actor from session
  });

  it('sec_no_audit_written_on_a_blocked_close', async () => {
    const { visitId, motherId } = await seedVisit('open');
    await seedInCareChild(visitId, motherId, 'Dato');
    await expect(svc.closeVisit(visitId, opPrincipal(operator))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await auditCount(visitId, 'visit.closed')).toBe(0);
  });
});
