import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql, asAuthenticated } from '../helpers/pg.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { dedupeKeyFor } from '../../src/modules/notifications/dto/notification.dto.js';

// ---------------------------------------------------------------------------
// us_email_verification [layer=be] — RLS backstop on public.notifications
// (tech.md threat model / migration 0010).
//
// The notifications ledger is SERVICE-ROLE ONLY: RLS is enabled with NO client
// policies, so NO client role (even the recipient mother, even reception_admin)
// may read or write it. This proves a leaked client token cannot read another
// mother's send history or forge a send record. The server (service role) bypasses
// RLS — that is how the recorder writes it.
//
// Users are seeded via direct auth.users insert (no GoTrue network calls, avoiding
// 429 flakiness); we impersonate the `authenticated` role by setting the JWT claims
// GUC ourselves. asAuthenticated() ALWAYS rolls back, so the DB is left untouched.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let motherId: string;
let operatorId: string;
let seededId: string;

const createdUserIds = new Set<string>();

const claimsFor = (id: string, role: string) => ({
  sub: id,
  role: 'authenticated',
  app_metadata: { role },
});

beforeAll(async () => {
  sql = makeSql(4);
  motherId = await seedAuthUser(sql, `notif_rls_mother_${Date.now()}@example.test`);
  operatorId = await seedAuthUser(sql, `notif_rls_op_${Date.now()}@example.test`);
  createdUserIds.add(motherId);
  createdUserIds.add(operatorId);
  await sql`update public.users set role = 'reception_admin'::user_role where id = ${operatorId}`;

  const rows = await sql`
    insert into public.notifications (mother_id, kind, to_email, status, dedupe_key)
    values (${motherId}, 'email_verification', 'notif_rls_mother@example.test', 'sent',
            ${dedupeKeyFor(motherId, new Date().toISOString())})
    returning id`;
  seededId = rows[0]!.id as string;
}, 60_000);

afterAll(async () => {
  await sql`delete from public.notifications where id = ${seededId}`;
  await sql`delete from public.notifications where mother_id in ${sql([...createdUserIds])}`;
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('RLS backstop on public.notifications — service-role only, no client access', () => {
  it('forbidden_the recipient mother CANNOT read her own send record (internal ledger)', async () => {
    const ids = await asAuthenticated(sql, claimsFor(motherId, 'mother'), async (tx) => {
      const rows = await tx`select id from public.notifications where id = ${seededId}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toEqual([]); // RLS hides every row from clients
  });

  it('forbidden_a reception_admin CANNOT read the ledger either (no operator client policy)', async () => {
    const ids = await asAuthenticated(sql, claimsFor(operatorId, 'reception_admin'), async (tx) => {
      const rows = await tx`select id from public.notifications where id = ${seededId}`;
      return rows.map((r) => r.id as string);
    });
    expect(ids).toEqual([]);
  });

  it('forbidden_a client CANNOT forge a send record (INSERT denied by RLS)', async () => {
    await expect(
      asAuthenticated(sql, claimsFor(motherId, 'mother'), async (tx) => {
        await tx`insert into public.notifications (mother_id, kind, to_email, status, dedupe_key)
                 values (${motherId}, 'email_verification', 'x@example.test', 'sent', 'forged-key')`;
      }),
    ).rejects.toThrow();
  });

  it('service-role (server) MAY read the ledger — that is how the recorder + support work', async () => {
    const rows = await sql`select id from public.notifications where id = ${seededId}`;
    expect(rows.map((r) => r.id as string)).toContain(seededId);
  });
});
