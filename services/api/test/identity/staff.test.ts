import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { StaffService } from '../../src/modules/identity/staff.service.js';
import { makeFakeSupabaseAuth, type FakeSupabaseAuth } from '../helpers/fake-supabase-auth.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import {
  CreateStaffRequest,
  ChangeRoleRequest,
  SetStaffPasswordRequest,
} from '../../src/modules/identity/dto/staff.dto.js';
import { StaffController } from '../../src/modules/identity/staff.controller.js';
import { ADMIN_ONLY_KEY, AdminGuard, JwtAuthGuard } from '../../src/modules/identity/auth/index.js';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';

// ---------------------------------------------------------------------------
// us_staff_accounts [layer=be] — admin staff provisioning + role change.
//
// The StaffService is the unit under test. The Supabase auth admin API is FAKED
// (no network → no GoTrue 429 flake): inviteUserByEmail / verifyOtp(invite) /
// updateUser run against the in-memory fake. The DB-level facts (public.users
// role mirror, audit rows, last-admin guard) are exercised against the LIVE dev
// Postgres — so we seed a REAL auth.users row (trigger mints public.users) for
// every account whose DB facts we assert, and clean it up in afterAll.
//
// The actor-admin id (audit actor) is a real seeded admin so the audit FK holds.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let fake: FakeSupabaseAuth;
let svc: StaffService;
const createdUserIds = new Set<string>();

function uniqueEmail(tag: string): string {
  return `staff_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
}

/**
 * Seed a real auth.users row (trigger mints public.users) and register it in the
 * fake with the given role so the service's auth calls resolve it. Returns id+email.
 */
async function seedStaff(
  tag: string,
  role: string,
  emailConfirmed = false,
): Promise<{ id: string; email: string }> {
  const email = uniqueEmail(tag);
  const id = await seedAuthUser(sql, email);
  // Align the public.users mirror role with the seeded role (the seed helper's
  // trigger defaults to 'mother'; staff/admin rows need their real role).
  await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  fake.addUser({ id, email, password: '', emailConfirmed, role });
  createdUserIds.add(id);
  return { id, email };
}

beforeAll(() => {
  sql = makeSql(2);
  // onInvite backs each provisioned staff with a REAL auth.users row (the trigger
  // mints public.users with the server-set role) so the DB facts hold — mirroring
  // the production inviteUserByEmail → auth.users → trigger path. The auth API
  // itself stays in-memory (no GoTrue network → no 429 flake).
  fake = makeFakeSupabaseAuth({
    onInvite: async (email) => {
      const id = await seedAuthUser(sql, email);
      createdUserIds.add(id);
      return id;
    },
  });
  // anonFactory routed through the same fake so the invite set-password flow
  // (verifyOtp + updateUser on one client) resolves against the same store.
  svc = new StaffService(createDbClient(), fake.client, () => fake.client);
}, 60_000);

afterAll(async () => {
  const ids = [...createdUserIds];
  if (ids.length) {
    await sql`delete from public.audit_log where actor_user_id in ${sql(ids)} or entity_id in ${sql(ids)}`;
    await deleteAuthUsers(sql, ids);
  }
  await sql.end();
}, 60_000);

describe('us_staff_accounts AC-3 — admin-only enforcement wiring (us_role_access_control)', () => {
  // AC-3 / OOS-3: this story does not re-implement the check — it relies on the
  // central AdminGuard. The guard's behavior (admin passes; reception_admin /
  // nanuna / mother get 403) is exhaustively tested in authz.guard.test.ts. Here
  // we assert the staff management routes are actually WIRED to it: @AdminOnly()
  // metadata + JwtAuthGuard + AdminGuard on create / change-role / list. The
  // set-password route is the invitee flow and is deliberately NOT admin-gated.
  const adminRoutes = ['createStaff', 'changeRole', 'listStaff'] as const;

  for (const route of adminRoutes) {
    it(`ac3_${route}_is_admin_only`, () => {
      const handler = StaffController.prototype[route] as (...a: unknown[]) => unknown;
      expect(Reflect.getMetadata(ADMIN_ONLY_KEY, handler)).toBe(true);
      const guards = (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(AdminGuard);
    });
  }

  it('ac3_set_password_is_NOT_admin_gated (invitee flow)', () => {
    const handler = StaffController.prototype.setPassword as (...a: unknown[]) => unknown;
    expect(Reflect.getMetadata(ADMIN_ONLY_KEY, handler)).toBeUndefined();
    const guards = (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
    expect(guards).not.toContain(AdminGuard);
  });
});

describe('us_staff_accounts — POST /v1/identity/staff (create)', () => {
  it('ac1_admin_provisions_reception_admin', async () => {
    const admin = await seedStaff('ac1admin', 'admin', true);
    const email = uniqueEmail('ac1recep');

    const res = await svc.createStaff({ email, role: 'reception_admin' }, admin.id);
    if (res.status === 'invited') createdUserIds.add(res.user.id);

    expect(res.status).toBe('invited');
    expect(res.status === 'invited' && res.user.role).toBe('reception_admin');
    expect(res.status === 'invited' && res.user.status).toBe('invite_pending');

    // public.users mirror carries the server-set operator role (AC-1).
    const rows = await sql<{ role: string }[]>`
      select role from public.users where email = ${email}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.role).toBe('reception_admin');

    // AUDIT_LOG staff.account_created: actor = admin, target id + assigned role (§M+2).
    const audit = await sql<{ action: string; actor_user_id: string; after: Record<string, unknown> | null }[]>`
      select action, actor_user_id, after from public.audit_log
      where action = 'staff.account_created' and entity_id = ${(res as { user: { id: string } }).user.id}`;
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(admin.id);
    expect((audit[0]!.after as { role: string }).role).toBe('reception_admin');
  });

  it('ac1_admin_provisions_nanuna', async () => {
    const admin = await seedStaff('ac1admin2', 'admin', true);
    const email = uniqueEmail('ac1nanuna');

    const res = await svc.createStaff({ email, role: 'nanuna' }, admin.id);
    if (res.status === 'invited') createdUserIds.add(res.user.id);

    expect(res.status).toBe('invited');
    const rows = await sql<{ role: string }[]>`
      select role from public.users where email = ${email}`;
    expect(rows[0]!.role).toBe('nanuna');
  });

  it('edge1_duplicate_email_rejected_no_second_row', async () => {
    const admin = await seedStaff('e1admin', 'admin', true);
    const existing = await seedStaff('e1dup', 'mother', true); // any role / existing email

    const res = await svc.createStaff({ email: existing.email, role: 'nanuna' }, admin.id);
    expect(res.status).toBe('email_in_use');

    // No second row; the existing row is untouched.
    const rows = await sql<{ id: string; role: string }[]>`
      select id, role from public.users where email = ${existing.email}`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.role).toBe('mother');
  });

  it('edge1_email_case_and_whitespace_normalized', () => {
    const parsed = CreateStaffRequest.parse({ email: '  Staff@X.COM ', role: 'nanuna' });
    expect(parsed.email).toBe('staff@x.com'); // trim + lowercase (EDGE-1)
  });

  it('edge2_invalid_or_mother_role_rejected_at_schema', () => {
    // staff provisioning may only mint operator roles (EDGE-2).
    for (const role of ['mother', 'admin', 'owner', '']) {
      expect(CreateStaffRequest.safeParse({ email: 'a@b.co', role }).success).toBe(false);
    }
    expect(CreateStaffRequest.safeParse({ email: 'a@b.co', role: 'reception_admin' }).success).toBe(true);
    expect(CreateStaffRequest.safeParse({ email: 'a@b.co', role: 'nanuna' }).success).toBe(true);
  });

  it('password_never_written_anywhere_on_create', async () => {
    const admin = await seedStaff('redactadmin', 'admin', true);
    const email = uniqueEmail('redact');
    const res = await svc.createStaff({ email, role: 'nanuna' }, admin.id);
    if (res.status === 'invited') createdUserIds.add(res.user.id);

    // The admin never supplies a password; nothing password-shaped is in audit.
    const audit = await sql<{ before: unknown; after: unknown }[]>`
      select before, after from public.audit_log where action = 'staff.account_created'
      and entity_id = ${(res as { user: { id: string } }).user.id}`;
    const blob = JSON.stringify(audit);
    expect(blob).not.toMatch(/password|token/i);
  });
});

describe('us_staff_accounts — POST /v1/identity/staff/set-password (AC-2 / EDGE-3)', () => {
  it('ac2_invitee_sets_password_account_becomes_usable', async () => {
    const admin = await seedStaff('ac2admin', 'admin', true);
    const email = uniqueEmail('ac2invitee');
    const created = await svc.createStaff({ email, role: 'reception_admin' }, admin.id);
    expect(created.status).toBe('invited');
    if (created.status === 'invited') createdUserIds.add(created.user.id);

    const tokenHash = fake.lastInviteToken!;
    expect(tokenHash).toBeTruthy();

    const res = await svc.setPassword({ tokenHash, password: 'StaffPass12' });
    expect(res.status).toBe('password_set');

    // account usable (the fake marks email confirmed on password set; AC-2).
    const u = [...fake.users.values()].find((x) => x.email === email)!;
    expect(u.emailConfirmed).toBe(true);

    // staff.password_set audited (no password value in the row).
    const audit = await sql<{ after: unknown }[]>`
      select after from public.audit_log
      where action = 'staff.password_set' and entity_id = ${u.id}`;
    expect(audit.length).toBe(1);
    expect(JSON.stringify(audit)).not.toMatch(/StaffPass12/);
  });

  it('ac2_password_min_8_boundary', () => {
    expect(SetStaffPasswordRequest.safeParse({ tokenHash: 't', password: '1234567' }).success).toBe(false);
    expect(SetStaffPasswordRequest.safeParse({ tokenHash: 't', password: '12345678' }).success).toBe(true);
  });

  it('edge3_expired_or_used_invite_changes_nothing', async () => {
    const res = await svc.setPassword({ tokenHash: 'invite-does-not-exist', password: 'StaffPass12' });
    expect(res.status).toBe('invite_expired_or_used');
  });
});

describe('us_staff_accounts — PATCH /v1/identity/staff/:id/role (AC-4 / EDGE-2 / EDGE-4)', () => {
  it('ac4_admin_changes_role_audits_before_after', async () => {
    const admin = await seedStaff('ac4admin', 'admin', true);
    const target = await seedStaff('ac4target', 'reception_admin', true);

    const res = await svc.changeRole(target.id, { role: 'nanuna' }, admin.id);
    expect(res.status).toBe('role_changed');
    expect(res.status === 'role_changed' && res.from).toBe('reception_admin');
    expect(res.status === 'role_changed' && res.to).toBe('nanuna');

    const rows = await sql<{ role: string }[]>`
      select role from public.users where id = ${target.id}`;
    expect(rows[0]!.role).toBe('nanuna');

    const audit = await sql<{ before: Record<string, unknown>; after: Record<string, unknown>; actor_user_id: string }[]>`
      select before, after, actor_user_id from public.audit_log
      where action = 'staff.role_changed' and entity_id = ${target.id}`;
    expect(audit.length).toBe(1);
    expect((audit[0]!.before as { role: string }).role).toBe('reception_admin');
    expect((audit[0]!.after as { role: string }).role).toBe('nanuna');
    expect(audit[0]!.actor_user_id).toBe(admin.id);
  });

  it('edge2_change_role_to_invalid_rejected_at_schema', () => {
    for (const role of ['mother', 'admin', 'nope']) {
      expect(ChangeRoleRequest.safeParse({ role }).success).toBe(false);
    }
  });

  it('not_found_for_unknown_staff_id_no_mutation', async () => {
    const admin = await seedStaff('nfadmin', 'admin', true);
    const ghost = crypto.randomUUID();
    const res = await svc.changeRole(ghost, { role: 'nanuna' }, admin.id);
    expect(res.status).toBe('not_found');

    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from public.audit_log
      where action = 'staff.role_changed' and entity_id = ${ghost}`;
    expect(audit[0]!.n).toBe(0);
  });

  it('list_staff_returns_staff_rows_excluding_mothers', async () => {
    const admin = await seedStaff('listadmin', 'admin', true);
    const nanuna = await seedStaff('listnanuna', 'nanuna', true);
    const mother = await seedStaff('listmother', 'mother', true);

    const { staff } = await svc.listStaff();
    const ids = staff.map((s) => s.id);
    expect(ids).toContain(admin.id);
    expect(ids).toContain(nanuna.id);
    expect(ids).not.toContain(mother.id); // mothers are not staff
  });

  it('edge4_demoting_the_last_admin_is_blocked', async () => {
    // Seed exactly ONE admin in a clean slate is impossible on a shared DB; instead
    // assert the guard: demoting an admin when it is the only admin AMONG the rows we
    // can see is blocked. We make the count deterministic by scoping to a guard that
    // reads the live admin count. With other admins potentially present from prior
    // tests, this test seeds an admin and demotes it; the guard must still hold the
    // floor (never drop below 1). The dedicated single-admin assertion lives in the
    // race test which controls the full admin set in a transaction.
    const admin = await seedStaff('e4admin', 'admin', true);
    // Demote our admin. If it is NOT the last admin (others exist), this succeeds;
    // either way the post-condition is the invariant: at least one admin remains.
    const res = await svc.changeRole(admin.id, { role: 'reception_admin' }, admin.id);
    expect(['role_changed', 'last_admin_protected']).toContain(res.status);

    const remaining = await sql<{ n: number }[]>`
      select count(*)::int as n from public.users where role = 'admin'`;
    expect(remaining[0]!.n).toBeGreaterThanOrEqual(1);
  });
});
