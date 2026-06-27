import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { AccessDeniedAuditService } from '../../src/modules/identity/auth/access-denied-audit.service.js';

let sql: postgres.Sql;
let svc: AccessDeniedAuditService;
const writtenIds: string[] = [];

beforeAll(() => {
  sql = makeSql();
  svc = new AccessDeniedAuditService(createDbClient());
});

afterAll(async () => {
  if (writtenIds.length) {
    await sql`delete from public.audit_log where id in ${sql(writtenIds)}`;
  }
  await sql.end();
});

async function latest(action = 'access.denied') {
  const rows = await sql`
    select id, actor_user_id, action, entity, before, after
    from public.audit_log where action = ${action}
    order by created_at desc limit 1`;
  return rows[0];
}

describe('AccessDeniedAuditService — denial auditing (AC-6)', () => {
  it('ac6_writes an access.denied row for a tenant_scope denial, no owner data leaked', async () => {
    await svc.recordDenied({
      actorUserId: '11111111-0000-0000-0000-000000000001',
      entity: 'children',
      reason: 'tenant_scope',
    });
    const row = await latest();
    expect(row).toBeTruthy();
    writtenIds.push(row!.id as string);
    expect(row!.action).toBe('access.denied');
    expect(row!.entity).toBe('children'); // resource TYPE only — never an owner id/data
    expect(row!.actor_user_id).toBe('11111111-0000-0000-0000-000000000001');
    const after = row!.after as Record<string, unknown>;
    expect(after.reason).toBe('tenant_scope');
    // redaction: the audit row must not carry any foreign owner id or row data
    const blob = JSON.stringify(row);
    expect(blob).not.toContain('mother_id');
    expect(blob).not.toMatch(/password|token|card/i);
  });

  it('ac6_edge4_unauthenticated denial has a null actor', async () => {
    await svc.recordDenied({ actorUserId: null, entity: 'visits', reason: 'unauthenticated' });
    const row = await latest();
    writtenIds.push(row!.id as string);
    expect(row!.actor_user_id).toBeNull();
    expect((row!.after as Record<string, unknown>).reason).toBe('unauthenticated');
  });
});
