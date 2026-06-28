import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ProfilesService } from '../../src/modules/profiles/profiles.service.js';
import { TenantScopeService } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_edit_child_profile [layer=be] — updateChild against the LIVE dev DB.
//
// Reuses the create-child harness: a real auth.users row (handle_new_user mints
// public.users) so children.mother_id + audit FKs hold; a Principal built exactly
// as JwtAuthGuard would. mother_id always comes from the session, never the body.
// Every seeded row is cleaned up in afterAll (audit + children, then auth.users).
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

const isoYearsAgo = (years: number, days = 0): string => {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() + days),
  );
  return d.toISOString().slice(0, 10);
};

async function seedMother(tag: string): Promise<string> {
  const email = `edit_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
}

async function newChild(motherId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await svc.createChild(
    { name: 'Base', dateOfBirth: isoYearsAgo(3), ...extra } as never,
    principal(motherId),
  );
  createdChildIds.add(res.id);
  return res.id;
}

async function auditRows(childId: string, action: string) {
  return sql`
    select actor_user_id, action, before, after
    from public.audit_log
    where entity = 'children' and entity_id = ${childId} and action = ${action}
    order by created_at`;
}

beforeAll(async () => {
  sql = makeSql(2);
  const db = createDbClient();
  svc = new ProfilesService(db, new TenantScopeService(db));
  [motherA, motherB] = await Promise.all([seedMother('a'), seedMother('b')]);
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    await sql`delete from public.audit_log where entity = 'children' and entity_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('updateChild — edit any field (AC-1)', () => {
  it('ac1_edits multiple fields on an owned child; row updated, updated_at bumped', async () => {
    const id = await newChild(motherA, { preferences: 'old' });
    const beforeRow = await sql`select updated_at from public.children where id = ${id}`;

    const res = await svc.updateChild(
      id,
      { name: 'Mariam', preferences: 'new', specialNeeds: 'quiet' },
      principal(motherA),
    );

    expect(res.name).toBe('Mariam');
    expect(res.preferences).toBe('new');
    expect(res.specialNeeds).toBe('quiet');
    expect(res.motherId).toBe(motherA);

    const afterRow = await sql`select updated_at from public.children where id = ${id}`;
    expect(new Date(afterRow[0]!.updated_at).getTime()).toBeGreaterThan(
      new Date(beforeRow[0]!.updated_at).getTime(),
    );
  });

  it('ac1_an invalid merged result (future DOB) is rejected with NO write', async () => {
    const id = await newChild(motherA);
    const before = await sql`select date_of_birth from public.children where id = ${id}`;
    await expect(
      svc.updateChild(id, { dateOfBirth: isoYearsAgo(0, 5) }, principal(motherA)),
    ).rejects.toThrow();
    const after = await sql`select date_of_birth from public.children where id = ${id}`;
    expect(after[0]!.date_of_birth).toEqual(before[0]!.date_of_birth);
  });
});

describe('updateChild — sensitive edits audited with redacted before/after (AC-2, §M+2)', () => {
  it('ac2_editing allergies writes child.updated with redaction; raw value never in the trail', async () => {
    const id = await newChild(motherA, { allergies: 'peanuts' });
    await svc.updateChild(id, { allergies: 'shellfish' }, principal(motherA));

    const audit = await auditRows(id, 'child.updated');
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(motherA);

    const json = JSON.stringify({ before: audit[0]!.before, after: audit[0]!.after });
    expect(json).not.toContain('peanuts');
    expect(json).not.toContain('shellfish');
    expect((audit[0]!.before as Record<string, unknown>).allergies).toEqual({ set: true });
    expect((audit[0]!.after as Record<string, unknown>).allergies).toEqual({ set: true });
    // unchanged fields are absent from the diff
    expect(Object.keys(audit[0]!.after as object)).toEqual(['allergies']);
  });

  it('ac2_editing medical_notes + photo redacts both; the photo path never leaks', async () => {
    const photo = `${motherA}/c/old.jpg`;
    const id = await newChild(motherA, { medicalNotes: 'asthma — inhaler', photoUrl: photo });
    await svc.updateChild(
      id,
      { medicalNotes: 'eczema', photoUrl: `${motherA}/c/new.png` },
      principal(motherA),
    );
    const audit = await auditRows(id, 'child.updated');
    const json = JSON.stringify(audit[0]);
    expect(json).not.toContain('asthma');
    expect(json).not.toContain('eczema');
    expect(json).not.toContain('inhaler');
    expect(json).not.toContain('old.jpg');
    expect(json).not.toContain('new.png');
  });
});

describe('updateChild — non-sensitive-only edit still audits (EDGE-3)', () => {
  it('edge3_a preferences-only edit writes a child.updated entry (verbatim, non-sensitive)', async () => {
    const id = await newChild(motherA, { preferences: 'drawing' });
    await svc.updateChild(id, { preferences: 'singing' }, principal(motherA));
    const audit = await auditRows(id, 'child.updated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).preferences).toBe('drawing');
    expect((audit[0]!.after as Record<string, unknown>).preferences).toBe('singing');
  });
});

describe('updateChild — clearing a sensitive field (EDGE-4)', () => {
  it('edge4_blanking allergies (null) is an audited change, not a no-op', async () => {
    const id = await newChild(motherA, { allergies: 'peanuts' });
    const res = await svc.updateChild(id, { allergies: null }, principal(motherA));
    expect(res.allergies).toBeNull();

    const audit = await auditRows(id, 'child.updated');
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as Record<string, unknown>).allergies).toEqual({ set: true });
    expect((audit[0]!.after as Record<string, unknown>).allergies).toBeNull();
    expect(JSON.stringify(audit[0]!.before)).not.toContain('peanuts');
  });
});

describe('updateChild — true no-op (no real change)', () => {
  it('noop_a patch that changes nothing writes no row and no audit', async () => {
    const id = await newChild(motherA, { preferences: 'same' });
    const beforeRow = await sql`select updated_at from public.children where id = ${id}`;
    await svc.updateChild(id, { preferences: 'same' }, principal(motherA));
    const afterRow = await sql`select updated_at from public.children where id = ${id}`;
    // updated_at unchanged ⇒ no UPDATE happened
    expect(new Date(afterRow[0]!.updated_at).getTime()).toBe(
      new Date(beforeRow[0]!.updated_at).getTime(),
    );
    const audit = await auditRows(id, 'child.updated');
    expect(audit.length).toBe(0);
  });
});

describe('updateChild — ownership (EDGE-1, §3)', () => {
  it('edge1_editing another mother’s child is rejected with no write or disclosure', async () => {
    const id = await newChild(motherA, { preferences: 'private' });
    await expect(
      svc.updateChild(id, { preferences: 'tampered' }, principal(motherB)),
    ).rejects.toThrow();
    // motherA's row is untouched
    const row = await sql`select preferences from public.children where id = ${id}`;
    expect(row[0]!.preferences).toBe('private');
    // no audit was written by the foreign attempt
    const audit = await auditRows(id, 'child.updated');
    expect(audit.length).toBe(0);
  });

  it('edge1_a photoUrl outside the caller’s own prefix is rejected', async () => {
    const id = await newChild(motherA);
    await expect(
      svc.updateChild(id, { photoUrl: `${motherB}/stolen/p.jpg` }, principal(motherA)),
    ).rejects.toThrow();
  });
});
