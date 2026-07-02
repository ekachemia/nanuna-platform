import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { makeTestUser, deleteAllTestUsers, type TestUser } from '../helpers/supabase-test-users.js';

// ---------------------------------------------------------------------------
// us_providers_rooms [layer=be] — RLS backstop on public.providers + public.rooms
// (D-3, §3). Mirrors services-rls.test.ts.
//
// The guard authorizes writes to reception_admin/admin at the app boundary; THIS
// test proves the Postgres RLS backstop independently:
//   - any authenticated user (a mother) MAY read the resources (booking form source, AC-5);
//   - a NON-operator (mother) inserting/updating a provider or room is DENIED by RLS
//     (a leaked mother token cannot tamper with the bookable resource set);
//   - a reception_admin MAY insert + update.
//
// Rows are seeded via the service-role connection (bypasses RLS) and removed in
// afterAll. asAuthenticated() impersonates the `authenticated` role with real JWT
// claims and ALWAYS rolls back, so the DB is left untouched.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let mother: TestUser;
let operator: TestUser;
let seededProviderId: string;
let seededRoomId: string;

const claimsFor = (u: TestUser) => ({
  sub: u.id,
  role: 'authenticated',
  app_metadata: { role: u.role },
});

beforeAll(async () => {
  sql = makeSql(4);
  [mother, operator] = await Promise.all([
    makeTestUser('mother'),
    makeTestUser('reception_admin'),
  ]);
  const p = await sql`insert into public.providers (name, category) values ('RLS Provider', 'hair') returning id`;
  seededProviderId = p[0]!.id as string;
  const r = await sql`insert into public.rooms (name) values ('RLS Room') returning id`;
  seededRoomId = r[0]!.id as string;
}, 60_000);

afterAll(async () => {
  await sql`delete from public.providers where id = ${seededProviderId}`;
  await sql`delete from public.rooms where id = ${seededRoomId}`;
  await deleteAllTestUsers();
  await sql.end();
}, 60_000);

describe('RLS backstop on public.providers — read open, write operator-only (§3)', () => {
  it('ac5_a mother (authenticated) MAY read the providers', async () => {
    const ids = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`select id from public.providers where id = ${seededProviderId}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toContain(seededProviderId);
  });

  it('forbidden_a mother INSERTING a provider is denied by RLS', async () => {
    await expect(
      asAuthenticated(sql, claimsFor(mother), async (tx) => {
        await tx`insert into public.providers (name, category) values ('Forged', 'hair')`;
      }),
    ).rejects.toThrow();
  });

  it('forbidden_a mother UPDATING a provider changes ZERO rows (RLS USING hides the row)', async () => {
    const affected = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`update public.providers set active = false where id = ${seededProviderId} returning id`;
      return rows.length;
    });
    expect(affected).toBe(0);
  });

  it('ac1_a reception_admin MAY insert a provider at the data layer', async () => {
    const inserted = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`insert into public.providers (name, category) values ('Operator Insert', 'nail') returning id`;
      return rows.length;
    });
    expect(inserted).toBe(1); // (rolled back — no persistence)
  });

  it('ac3_a reception_admin MAY update a provider at the data layer', async () => {
    const updated = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`update public.providers set name = 'Renamed' where id = ${seededProviderId} returning id`;
      return rows.length;
    });
    expect(updated).toBe(1); // (rolled back — no persistence)
  });
});

describe('RLS backstop on public.rooms — read open, write operator-only (§3)', () => {
  it('ac5_a mother (authenticated) MAY read the rooms', async () => {
    const ids = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`select id from public.rooms where id = ${seededRoomId}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toContain(seededRoomId);
  });

  it('forbidden_a mother INSERTING a room is denied by RLS', async () => {
    await expect(
      asAuthenticated(sql, claimsFor(mother), async (tx) => {
        await tx`insert into public.rooms (name) values ('Forged Room')`;
      }),
    ).rejects.toThrow();
  });

  it('forbidden_a mother UPDATING a room changes ZERO rows (RLS USING hides the row)', async () => {
    const affected = await asAuthenticated(sql, claimsFor(mother), async (tx) => {
      const rows = await tx`update public.rooms set active = false where id = ${seededRoomId} returning id`;
      return rows.length;
    });
    expect(affected).toBe(0);
  });

  it('ac2_a reception_admin MAY insert a room at the data layer', async () => {
    const inserted = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`insert into public.rooms (name) values ('Operator Room') returning id`;
      return rows.length;
    });
    expect(inserted).toBe(1); // (rolled back — no persistence)
  });

  it('ac3_a reception_admin MAY update a room at the data layer', async () => {
    const updated = await asAuthenticated(sql, claimsFor(operator), async (tx) => {
      const rows = await tx`update public.rooms set name = 'Renamed Room' where id = ${seededRoomId} returning id`;
      return rows.length;
    });
    expect(updated).toBe(1); // (rolled back — no persistence)
  });
});
