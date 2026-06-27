import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { TenantScopeService } from '../../src/modules/identity/auth/tenant-scope.js';
import { ForbiddenAuthzException, type Principal } from '../../src/modules/identity/auth/index.js';

let sql: postgres.Sql;
let svc: TenantScopeService;
const nanuna: Principal = {
  userId: 'dddddddd-0000-0000-0000-000000000004',
  role: 'nanuna',
  motherId: null,
};

beforeAll(() => {
  sql = makeSql();
  svc = new TenantScopeService(createDbClient());
});
afterAll(async () => {
  await sql.end();
});

describe('TenantScope.assertNanunaAssigned (AC-2 / EDGE-3)', () => {
  // custody_records is owned by the childcare story and not created yet. The
  // helper MUST fail closed: no in_care assignment resolvable => Forbidden.
  // (When the table lands, the in_care join governs — AC-2/EDGE-3 — and is
  // enforced at the data boundary by the RLS template this story defines.)
  it('ac2_edge3_a nanuna with no resolvable in_care assignment is Forbidden (fail-closed)', async () => {
    await expect(
      svc.assertNanunaAssigned('00000000-0000-0000-0000-0000000000ff', nanuna),
    ).rejects.toBeInstanceOf(ForbiddenAuthzException);
  });

  it('ac2_emits the canonical in_care custody SQL template (the reusable deliverable)', () => {
    const tmpl = svc.nanunaCareScopeSqlTemplate();
    expect(tmpl).toMatch(/custody_records/);
    expect(tmpl).toMatch(/nanuna_id\s*=\s*auth\.uid\(\)/);
    expect(tmpl).toMatch(/status\s*=\s*'in_care'/);
  });
});
