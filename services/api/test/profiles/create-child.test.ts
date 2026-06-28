import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ProfilesService } from '../../src/modules/profiles/profiles.service.js';
import { TenantScopeService } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_create_child_profile [layer=be] — ProfilesService against the LIVE dev DB.
//
// We seed a REAL auth.users row (the handle_new_user trigger mints public.users)
// so the children.mother_id FK + audit FK hold, build a Principal exactly as
// JwtAuthGuard would, and drive the service. mother_id is taken from the session
// (Principal), never the body. Every seeded row is cleaned up in afterAll
// (delete children first — FK is ON DELETE RESTRICT — then auth.users).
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
  const email = `child_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  createdUserIds.add(id);
  return id;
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

describe('createChild — happy path (AC-1)', () => {
  it('ac1_creates a row with mother_id from the session and optional fields null; audit child.created written redacted; appears in list', async () => {
    const res = await svc.createChild({ name: 'Mariam', dateOfBirth: isoYearsAgo(3) }, principal(motherA));
    createdChildIds.add(res.id);

    expect(res.motherId).toBe(motherA); // === auth.uid(), not from the body
    expect(res.name).toBe('Mariam');
    expect(res.allergies).toBeNull();
    expect(res.medicalNotes).toBeNull();
    expect(res.specialNeeds).toBeNull();
    expect(res.preferences).toBeNull();
    expect(res.photoUrl).toBeNull();
    expect(res.archivedAt).toBeNull();

    // row really exists, owned by motherA
    const rows = await sql`select mother_id from public.children where id = ${res.id}`;
    expect(rows[0]!.mother_id).toBe(motherA);

    // audit child.created written, actor = mother
    const audit = await sql`
      select actor_user_id, action, entity, after
      from public.audit_log where entity = 'children' and entity_id = ${res.id}`;
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('child.created');
    expect(audit[0]!.actor_user_id).toBe(motherA);

    // appears in the mother's list
    const list = await svc.listChildren(principal(motherA));
    expect(list.children.some((c) => c.id === res.id)).toBe(true);
  });
});

describe('createChild — optional fields + audit redaction (AC-2, EDGE-5)', () => {
  it('ac2_stores all optional fields and REDACTS allergies/medical_notes/photo_url in the audit after', async () => {
    const photoPath = `${motherA}/child/photo.jpg`;
    const res = await svc.createChild(
      {
        name: 'Nino',
        dateOfBirth: isoYearsAgo(5),
        allergies: 'peanuts',
        medicalNotes: 'asthma — inhaler',
        specialNeeds: 'quiet space',
        preferences: 'drawing',
        photoUrl: photoPath,
      },
      principal(motherA),
    );
    createdChildIds.add(res.id);

    // values are stored as given
    expect(res.allergies).toBe('peanuts');
    expect(res.medicalNotes).toBe('asthma — inhaler');
    expect(res.photoUrl).toBe(photoPath);

    // the AUDIT after must NOT contain the raw sensitive values
    const audit = await sql`select after from public.audit_log where entity='children' and entity_id=${res.id}`;
    const afterJson = JSON.stringify(audit[0]!.after);
    expect(afterJson).not.toContain('peanuts');
    expect(afterJson).not.toContain('asthma');
    expect(afterJson).not.toContain('inhaler');
    expect(afterJson).not.toContain('photo.jpg');
    // presence markers instead
    expect((audit[0]!.after as Record<string, unknown>).allergies).toEqual({ set: true });
    expect((audit[0]!.after as Record<string, unknown>).photoUrl).toEqual({ set: true });
  });
});

describe('createChild — multiple children + duplicate names (AC-5, EDGE-2)', () => {
  it('ac5_a mother can create multiple children, including two with the SAME name (disambiguated by id)', async () => {
    const a = await svc.createChild({ name: 'Same', dateOfBirth: isoYearsAgo(2) }, principal(motherA));
    const b = await svc.createChild({ name: 'Same', dateOfBirth: isoYearsAgo(4) }, principal(motherA));
    createdChildIds.add(a.id);
    createdChildIds.add(b.id);
    expect(a.id).not.toBe(b.id);
    expect(a.name).toBe(b.name);
    expect(a.motherId).toBe(motherA);
    expect(b.motherId).toBe(motherA);
  });
});

describe('createChild — DB CHECK boundaries (AC-4, EDGE-1)', () => {
  it('ac4_a future dateOfBirth is rejected by the DB CHECK (no row) even if it bypassed Zod', async () => {
    const future = isoYearsAgo(0, 5);
    await expect(
      svc.createChild({ name: 'Future', dateOfBirth: future }, principal(motherA)),
    ).rejects.toThrow();
  });
});

describe('createChild — photo path ownership (tenancy / Storage RLS)', () => {
  it('rejects a photoUrl that points outside the caller’s own prefix (no row)', async () => {
    await expect(
      svc.createChild(
        { name: 'X', dateOfBirth: isoYearsAgo(1), photoUrl: `${motherB}/stolen/photo.jpg` },
        principal(motherA),
      ),
    ).rejects.toThrow();
  });

  it('accepts a photoUrl under the caller’s own prefix', async () => {
    const res = await svc.createChild(
      { name: 'Y', dateOfBirth: isoYearsAgo(1), photoUrl: `${motherA}/ok/photo.jpg` },
      principal(motherA),
    );
    createdChildIds.add(res.id);
    expect(res.photoUrl).toBe(`${motherA}/ok/photo.jpg`);
  });
});

describe('createChild — non-mother principal is forbidden (§3)', () => {
  it('a staff principal (no tenant root) cannot create a child', async () => {
    const staff: Principal = { userId: 'staff-1', role: 'reception_admin', motherId: null };
    await expect(svc.createChild({ name: 'Z', dateOfBirth: isoYearsAgo(1) }, staff)).rejects.toThrow();
  });
});

describe('listChildren — scoped to the session mother (AC-3)', () => {
  it('ac3_motherB never sees motherA’s children', async () => {
    const own = await svc.createChild({ name: 'B-child', dateOfBirth: isoYearsAgo(2) }, principal(motherB));
    createdChildIds.add(own.id);
    const list = await svc.listChildren(principal(motherB));
    // every returned child is owned by motherB; none belong to motherA
    expect(list.children.every((c) => c.motherId === motherB)).toBe(true);
    expect(list.children.some((c) => c.motherId === motherA)).toBe(false);
  });
});
