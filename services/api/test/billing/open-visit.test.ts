import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { BillingService } from '../../src/modules/billing/billing.service.js';
import { BillingEventPublisher } from '../../src/modules/billing/billing.events.js';
import { OpenVisitRequest } from '../../src/modules/billing/dto/visit.dto.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_open_visit [layer=be] — open (or reuse) the mother's single OPEN visit,
// against the LIVE dev DB.
//
// A reception_admin opens a VISIT for a mother on arrival. We seed REAL
// auth.users rows (handle_new_user mints public.users so the mother_id/opened_by
// FKs and audit_log.actor_user_id FKs hold), build a Principal exactly as
// JwtAuthGuard would, and drive BillingService. Key rules under test:
//   - AC-1: a first open creates one row (status=open, opened_by=operator,
//     total_gel=0 tetri), a `visit.opened` audit (before null, after row), and
//     the billing.visit.opened event fires;
//   - AC-2/AC-3/D-3: re-open reuses the existing open visit (no 2nd row, no audit,
//     no event) — the idempotent no-op;
//   - AC-4/EDGE-3: opening for a non-mother / unknown id ⇒ unknown_mother, no row;
//   - EDGE-2: a prior settled/payment_pending visit does NOT block a fresh open;
//   - EDGE-4: total_gel is 0 (integer tetri) at open.
// The mandatory §M+3.2 golden race is in open-visit-race.test.ts. Every seeded
// row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: BillingService;
let events: BillingEventPublisher;
let publishSpy: ReturnType<typeof vi.spyOn>;
let operator: string; // reception_admin
let mother: string; // role='mother'

const createdVisitMotherIds = new Set<string>();
const createdUserIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `visit_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

async function auditFor(visitId: string, action = 'visit.opened') {
  return sql`
    select actor_user_id, action, before, after from public.audit_log
    where entity = 'visits' and entity_id = ${visitId} and action = ${action}
    order by created_at`;
}

async function openVisitCount(motherId: string): Promise<number> {
  const rows = await sql`
    select count(*)::int as n from public.visits where mother_id = ${motherId} and status = 'open'`;
  return rows[0]!.n as number;
}

beforeAll(async () => {
  sql = makeSql(4);
  const db = createDbClient();
  events = new BillingEventPublisher();
  publishSpy = vi.spyOn(events, 'publish').mockImplementation(() => undefined);
  svc = new BillingService(db, events);
  [operator, mother] = await Promise.all([seedUser('op', 'reception_admin'), seedUser('m', 'mother')]);
  createdVisitMotherIds.add(mother);
}, 60_000);

afterAll(async () => {
  if (createdVisitMotherIds.size) {
    const motherIds = [...createdVisitMotherIds];
    const vids = await sql`select id from public.visits where mother_id in ${sql(motherIds)}`;
    const ids = vids.map((r) => r.id as string);
    if (ids.length) {
      await sql`delete from public.audit_log where entity = 'visits' and entity_id in ${sql(ids)}`;
      await sql`delete from public.visits where id in ${sql(ids)}`;
    }
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac1_open a visit for a mother with no open visit (AC-1, EDGE-4)', () => {
  it('ac1_creates one open row (opened_by=operator, total_gel=0 tetri), audit visit.opened, event fired', async () => {
    publishSpy.mockClear();
    const res = await svc.openVisit(mother, operatorPrincipal(operator));

    expect(res.created).toBe(true);
    expect(res.visit.status).toBe('open');
    expect(res.visit.motherId).toBe(mother);
    expect(res.visit.openedBy).toBe(operator);
    expect(res.visit.closedAt).toBeNull();
    expect(res.visit.closedBy).toBeNull();
    // EDGE-4 — total_gel is 0 tetri (integer minor units, §M+1) at open.
    expect(res.visit.totalGel).toBe(0);

    // exactly one open row exists for the mother.
    expect(await openVisitCount(mother)).toBe(1);

    // money stored as an integer bigint, not a decimal.
    const rows = await sql`select status, opened_by, total_gel from public.visits where id = ${res.visit.id}`;
    expect(rows[0]!.status).toBe('open');
    expect(rows[0]!.opened_by).toBe(operator);
    expect(Number(rows[0]!.total_gel)).toBe(0);
    expect(Number.isInteger(Number(rows[0]!.total_gel))).toBe(true);

    // §M+2 audit — visit.opened, actor = operator, before null, after = row.
    const audit = await auditFor(res.visit.id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.before).toBeNull();
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.status).toBe('open');
    expect(after.totalGel).toBe(0);

    // event fired ONCE on the genuine create.
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy.mock.calls[0]![0]).toMatchObject({
      type: 'billing.visit.opened',
      visitId: res.visit.id,
      motherId: mother,
      openedBy: operator,
    });
  });
});

describe('ac2_re-open reuses the existing open visit — idempotent no-op (AC-2/AC-3, D-3)', () => {
  it('ac2_second open returns the same row, no 2nd row, no new audit, no event', async () => {
    const m = await seedUser('reuse', 'mother');
    createdVisitMotherIds.add(m);

    const first = await svc.openVisit(m, operatorPrincipal(operator));
    expect(first.created).toBe(true);

    publishSpy.mockClear();
    const second = await svc.openVisit(m, operatorPrincipal(operator));

    // reuse path: same visit id, created:false.
    expect(second.created).toBe(false);
    expect(second.visit.id).toBe(first.visit.id);

    // still exactly one open row.
    expect(await openVisitCount(m)).toBe(1);

    // NO second visit.opened audit (still one total).
    const audit = await auditFor(first.visit.id);
    expect(audit.length).toBe(1);

    // NO event on reuse.
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('ac2_reuse returns the LIVE row (a total already set on the tab is preserved, not reset)', async () => {
    const m = await seedUser('livetab', 'mother');
    createdVisitMotherIds.add(m);
    const first = await svc.openVisit(m, operatorPrincipal(operator));
    // simulate a charge landing on the tab (a sibling story would do this).
    await sql`update public.visits set total_gel = 4200 where id = ${first.visit.id}`;

    const reuse = await svc.openVisit(m, operatorPrincipal(operator));
    expect(reuse.created).toBe(false);
    expect(reuse.visit.id).toBe(first.visit.id);
    // read-back is the live row, not an empty stub (AC-2).
    expect(reuse.visit.totalGel).toBe(4200);
  });
});

describe('ac4_authorization + target validation (AC-4, EDGE-3)', () => {
  it('ac4_opening for an unknown user id ⇒ unknown_mother, no visits row', async () => {
    const ghost = crypto.randomUUID();
    await expect(svc.openVisit(ghost, operatorPrincipal(operator))).rejects.toMatchObject({
      response: { status: 'unknown_mother' },
    });
    const rows = await sql`select 1 from public.visits where mother_id = ${ghost}`;
    expect(rows.length).toBe(0);
  });

  it('ac4_opening for a non-mother (operator) id ⇒ unknown_mother, no visits row (EDGE-3)', async () => {
    const staff = await seedUser('staff', 'reception_admin');
    await expect(svc.openVisit(staff, operatorPrincipal(operator))).rejects.toMatchObject({
      response: { status: 'unknown_mother' },
    });
    const rows = await sql`select 1 from public.visits where mother_id = ${staff}`;
    expect(rows.length).toBe(0);
  });
});

describe('edge2_prior settled/payment_pending visit does not block a fresh open (EDGE-2)', () => {
  it('edge2_a settled prior visit lets a new open be created (index scopes to status=open only)', async () => {
    const m = await seedUser('settled', 'mother');
    createdVisitMotherIds.add(m);
    const first = await svc.openVisit(m, operatorPrincipal(operator));
    // move the first visit out of 'open' (as close/settle would).
    await sql`update public.visits set status = 'settled', closed_at = now(), closed_by = ${operator} where id = ${first.visit.id}`;

    const second = await svc.openVisit(m, operatorPrincipal(operator));
    expect(second.created).toBe(true); // a genuine NEW open, not a reuse
    expect(second.visit.id).not.toBe(first.visit.id);
    expect(second.visit.status).toBe('open');
    // exactly one OPEN row now (the settled one does not count).
    expect(await openVisitCount(m)).toBe(1);
  });

  it('edge2_a payment_pending prior visit likewise lets a new open be created', async () => {
    const m = await seedUser('pp', 'mother');
    createdVisitMotherIds.add(m);
    const first = await svc.openVisit(m, operatorPrincipal(operator));
    await sql`update public.visits set status = 'payment_pending' where id = ${first.visit.id}`;
    const second = await svc.openVisit(m, operatorPrincipal(operator));
    expect(second.created).toBe(true);
    expect(await openVisitCount(m)).toBe(1);
  });
});

describe('dto_open-visit request contract (typed contract slot)', () => {
  it('rejects a missing motherId', () => {
    expect(OpenVisitRequest.safeParse({}).success).toBe(false);
  });
  it('rejects a non-uuid motherId', () => {
    expect(OpenVisitRequest.safeParse({ motherId: 'not-a-uuid' }).success).toBe(false);
  });
  it('accepts a valid uuid motherId', () => {
    expect(OpenVisitRequest.safeParse({ motherId: crypto.randomUUID() }).success).toBe(true);
  });
});

describe('mother_own_read (§3 tenant scope) — mother reads her own open visit', () => {
  it('a mother reads HER OWN open visit; the scope is her session motherId', async () => {
    const m = await seedUser('ownread', 'mother');
    createdVisitMotherIds.add(m);
    await svc.openVisit(m, operatorPrincipal(operator));

    const motherPrincipal: Principal = { userId: m, role: 'mother', motherId: m };
    const own = await svc.getOwnOpenVisit(motherPrincipal);
    expect(own.motherId).toBe(m);
    expect(own.status).toBe('open');
  });

  it('a mother with no open visit gets no_open_visit (404), not another mother row', async () => {
    const m = await seedUser('noopen', 'mother');
    const motherPrincipal: Principal = { userId: m, role: 'mother', motherId: m };
    await expect(svc.getOwnOpenVisit(motherPrincipal)).rejects.toMatchObject({
      response: { status: 'no_open_visit' },
    });
  });
});
