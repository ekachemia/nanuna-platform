import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { ensureCustodyTable } from '../childcare/ensure-custody-table.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ProfilesService } from '../../src/modules/profiles/profiles.service.js';
import { TenantScopeService } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_edit_child_profile [layer=be] — archiveChild against the LIVE dev DB.
//
// Archive is a SOFT-DELETE (set archived_at) — the row is never physically
// deleted (AC-3, D-1). Archived rows drop out of the active list (AC-4). The
// in-care guard (AC-5) reads public.custody_records, which is now OWNED by the
// CHILDCARE epic (us_child_checkin_assign, migration 0013) and EXISTS on the dev
// DB. The guard checks to_regclass first (still forward-compatible), then the
// EXISTS: with the table present but the child holding NO `in_care` row, archive
// proceeds. Idempotent re-archive (EDGE-2); ownership (EDGE-1).
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ProfilesService;
let motherA: string;
let motherB: string;
const createdChildIds = new Set<string>();
const createdUserIds = new Set<string>();

function principal(motherId: string): Principal {
  return { userId: motherId, role: 'mother', motherId };
}

const isoYearsAgo = (years: number): string => {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
};

async function seedMother(tag: string): Promise<string> {
  const email = `arch_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
}

async function newChild(motherId: string, name = 'Base'): Promise<string> {
  const res = await svc.createChild({ name, dateOfBirth: isoYearsAgo(3) }, principal(motherId));
  createdChildIds.add(res.id);
  return res.id;
}

async function archiveAudit(childId: string) {
  return sql`
    select actor_user_id, action, before, after
    from public.audit_log
    where entity = 'children' and entity_id = ${childId} and action = 'child.archived'`;
}

beforeAll(async () => {
  sql = makeSql(2);
  // custody_records is now owned by us_child_checkin_assign (migration 0013) and
  // present on the dev DB; ensure it (self-healing against parallel suites that
  // may transiently churn it). The archive in-care guard's EXISTS path is now the
  // ACTIVE path — with no in_care row for a child, archive still proceeds (AC-5).
  await ensureCustodyTable(sql);
  const db = createDbClient();
  svc = new ProfilesService(db, new TenantScopeService(db));
  [motherA, motherB] = await Promise.all([seedMother('a'), seedMother('b')]);

  // Sanity: custody_records IS present now (the childcare epic created it).
  const reg = await sql`select to_regclass('public.custody_records') as r`;
  expect(reg[0]!.r).not.toBeNull();
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    await sql`delete from public.audit_log where entity = 'children' and entity_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('archiveChild — soft-delete preserves the row (AC-3)', () => {
  it('ac3_sets archived_at, does NOT delete the row, writes child.archived (actor = mother)', async () => {
    const id = await newChild(motherA);
    const res = await svc.archiveChild(id, principal(motherA));

    expect(res.status).toBe('archived');
    expect(res.childId).toBe(id);
    expect(res.archivedAt).not.toBeNull();

    // Row still physically present (history references resolve) with archived_at set.
    const row = await sql`select id, archived_at from public.children where id = ${id}`;
    expect(row.length).toBe(1);
    expect(row[0]!.archived_at).not.toBeNull();

    const audit = await archiveAudit(id);
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(motherA);
  });
});

describe('archiveChild — archived rows hidden from the active list (AC-4)', () => {
  it('ac4_an archived child is absent from listChildren but still retrievable by id', async () => {
    const id = await newChild(motherA, 'ToHide');
    await svc.archiveChild(id, principal(motherA));

    const list = await svc.listChildren(principal(motherA));
    expect(list.children.some((c) => c.id === id)).toBe(false);

    // Still retrievable for historical record displays (row retained).
    const row = await sql`select id from public.children where id = ${id}`;
    expect(row.length).toBe(1);
  });
});

describe('archiveChild — in-care guard active, no in_care row (AC-5 / DEP-2)', () => {
  it('ac5_with custody_records PRESENT but the child not in_care, archive proceeds', async () => {
    const id = await newChild(motherA);
    const res = await svc.archiveChild(id, principal(motherA));
    // The guard's EXISTS finds no in_care custody row for this child ⇒ archive wins.
    expect(res.status).toBe('archived');
  });
});

describe('archiveChild — idempotent re-archive (EDGE-2)', () => {
  it('edge2_re-archiving returns already_archived with no second write and no duplicate audit', async () => {
    const id = await newChild(motherA);
    const first = await svc.archiveChild(id, principal(motherA));
    expect(first.status).toBe('archived');
    const firstArchivedAt = (
      await sql`select archived_at from public.children where id = ${id}`
    )[0]!.archived_at;

    const second = await svc.archiveChild(id, principal(motherA));
    expect(second.status).toBe('already_archived');

    // archived_at unchanged (no second write).
    const afterArchivedAt = (
      await sql`select archived_at from public.children where id = ${id}`
    )[0]!.archived_at;
    expect(new Date(afterArchivedAt).getTime()).toBe(new Date(firstArchivedAt).getTime());

    // exactly one child.archived audit row (no duplicate).
    const audit = await archiveAudit(id);
    expect(audit.length).toBe(1);
  });
});

describe('archiveChild — ownership (EDGE-1, §3)', () => {
  it('edge1_archiving another mother’s child is rejected; no archived_at, no disclosure', async () => {
    const id = await newChild(motherA);
    await expect(svc.archiveChild(id, principal(motherB))).rejects.toThrow();
    const row = await sql`select archived_at from public.children where id = ${id}`;
    expect(row[0]!.archived_at).toBeNull();
    const audit = await archiveAudit(id);
    expect(audit.length).toBe(0);
  });
});
