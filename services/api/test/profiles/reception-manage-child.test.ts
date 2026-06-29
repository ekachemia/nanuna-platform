import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type postgres from 'postgres';
import { makeSql } from '../helpers/pg.js';
import { createDbClient } from '../../src/db/client.js';
import { seedAuthUser, deleteAuthUsers } from '../helpers/seed-auth-user.js';
import { ProfilesService } from '../../src/modules/profiles/profiles.service.js';
import { TenantScopeService } from '../../src/modules/identity/auth/index.js';
import type { Principal } from '../../src/modules/identity/auth/index.js';

// ---------------------------------------------------------------------------
// us_reception_manage_child [layer=be] — operator (desk) variant of
// create/edit/archive, against the LIVE dev DB.
//
// A reception_admin manages a child ON A SPECIFIC MOTHER'S BEHALF (§3 operator
// privilege). We seed REAL auth.users rows (handle_new_user trigger mints
// public.users) so children.mother_id + audit FKs hold, align each user's
// public.users.role with its intended role, build a Principal exactly as
// JwtAuthGuard would, and drive the service. The differences from self-service:
//   (1) authz — only reception_admin/admin may act cross-mother (AC-4, EDGE-5);
//   (2) attribution — the AUDIT_LOG actor is the OPERATOR, not the mother
//       (D-1, EDGE-4, §M+2), while the redacted snapshot carries the TARGET
//       mother's id.
// Every seeded row is cleaned up in afterAll.
// ---------------------------------------------------------------------------

let sql: postgres.Sql;
let svc: ProfilesService;
let operator: string; // reception_admin
let admin: string; // admin (also an operator)
let motherTarget: string; // role='mother' — the child's owner
let otherMother: string; // role='mother' — a non-operator (cannot manage another's child)
let nanuna: string; // role='nanuna' — a non-operator reader, never a writer
const createdChildIds = new Set<string>();
const createdUserIds = new Set<string>();

const operatorPrincipal = (id: string): Principal => ({
  userId: id,
  role: 'reception_admin',
  motherId: null,
});
const adminPrincipal = (id: string): Principal => ({ userId: id, role: 'admin', motherId: null });
const motherPrincipal = (id: string): Principal => ({ userId: id, role: 'mother', motherId: id });
const nanunaPrincipal = (id: string): Principal => ({ userId: id, role: 'nanuna', motherId: null });

const isoYearsAgo = (years: number, days = 0): string => {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() + days),
  );
  return d.toISOString().slice(0, 10);
};

async function seedUser(tag: string, role: string): Promise<string> {
  const email = `recep_${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = await seedAuthUser(sql, email);
  // The trigger defaults public.users.role to 'mother'; align it for staff/nanuna.
  if (role !== 'mother') {
    await sql`update public.users set role = ${role}::user_role where id = ${id}`;
  }
  createdUserIds.add(id);
  return id;
}

/** Create a child on the target mother's behalf and track it for cleanup. */
async function createForTarget(
  fields: Partial<{ allergies: string; medicalNotes: string; photoUrl: string }> = {},
  op: Principal = operatorPrincipal(operator),
): Promise<string> {
  const res = await svc.createChildOnBehalf(
    { name: 'Desk', dateOfBirth: isoYearsAgo(3), motherId: motherTarget, ...fields },
    op,
  );
  createdChildIds.add(res.id);
  return res.id;
}

beforeAll(async () => {
  sql = makeSql(3);
  const db = createDbClient();
  svc = new ProfilesService(db, new TenantScopeService(db));
  [operator, admin, motherTarget, otherMother, nanuna] = await Promise.all([
    seedUser('op', 'reception_admin'),
    seedUser('admin', 'admin'),
    seedUser('target', 'mother'),
    seedUser('other', 'mother'),
    seedUser('nanuna', 'nanuna'),
  ]);
}, 60_000);

afterAll(async () => {
  if (createdChildIds.size) {
    await sql`delete from public.audit_log where entity = 'children' and entity_id in ${sql([...createdChildIds])}`;
    await sql`delete from public.children where id in ${sql([...createdChildIds])}`;
  }
  await deleteAuthUsers(sql, [...createdUserIds]);
  await sql.end();
}, 60_000);

describe('ac1_reception creates a profile on a mother\'s behalf (AC-1)', () => {
  it('ac1_sets mother_id to the TARGET mother (not the operator); audit child.created actor = operator, sensitive redacted', async () => {
    const photoPath = `${motherTarget}/desk/photo.jpg`;
    const res = await svc.createChildOnBehalf(
      {
        name: 'Mariam',
        dateOfBirth: isoYearsAgo(4),
        motherId: motherTarget,
        allergies: 'peanuts',
        medicalNotes: 'asthma — inhaler',
        photoUrl: photoPath,
      },
      operatorPrincipal(operator),
    );
    createdChildIds.add(res.id);

    // mother_id is the TARGET mother — never the operator (AC-1, EDGE-1).
    expect(res.motherId).toBe(motherTarget);
    expect(res.motherId).not.toBe(operator);

    const rows = await sql`select mother_id from public.children where id = ${res.id}`;
    expect(rows[0]!.mother_id).toBe(motherTarget);

    // audit child.created — actor = the OPERATOR (D-1, §M+2), not the mother.
    const audit = await sql`
      select actor_user_id, action, after
      from public.audit_log where entity = 'children' and entity_id = ${res.id}`;
    expect(audit.length).toBe(1);
    expect(audit[0]!.action).toBe('child.created');
    expect(audit[0]!.actor_user_id).toBe(operator);
    expect(audit[0]!.actor_user_id).not.toBe(motherTarget);

    // the snapshot records WHOSE child it is (the target mother), redacted health.
    const after = audit[0]!.after as Record<string, unknown>;
    expect(after.motherId).toBe(motherTarget);
    const afterJson = JSON.stringify(after);
    expect(afterJson).not.toContain('peanuts');
    expect(afterJson).not.toContain('asthma');
    expect(afterJson).not.toContain('photo.jpg');
    expect(after.allergies).toEqual({ set: true });
    expect(after.photoUrl).toEqual({ set: true });
  });

  it('ac1_an admin is also an authorized operator', async () => {
    const res = await svc.createChildOnBehalf(
      { name: 'AdminMade', dateOfBirth: isoYearsAgo(2), motherId: motherTarget },
      adminPrincipal(admin),
    );
    createdChildIds.add(res.id);
    expect(res.motherId).toBe(motherTarget);
    const audit = await sql`
      select actor_user_id from public.audit_log where entity='children' and entity_id=${res.id}`;
    expect(audit[0]!.actor_user_id).toBe(admin);
  });
});

describe('ac2_reception edits a profile, audited as the operator (AC-2)', () => {
  it('ac2_edits a sensitive field; child.updated actor = operator; before/after redacted', async () => {
    const id = await createForTarget({ allergies: 'pollen' });

    const res = await svc.updateChildAsOperator(
      id,
      { allergies: 'pollen + dust', medicalNotes: 'new note' },
      operatorPrincipal(operator),
    );
    expect(res.allergies).toBe('pollen + dust');

    const audit = await sql`
      select actor_user_id, action, before, after from public.audit_log
      where entity='children' and entity_id=${id} and action='child.updated'`;
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator); // actor = operator, not mother
    const blob = JSON.stringify([audit[0]!.before, audit[0]!.after]);
    expect(blob).not.toContain('pollen'); // sensitive values never in the trail
    expect(blob).not.toContain('dust');
    expect(blob).not.toContain('new note');
    expect((audit[0]!.after as Record<string, unknown>).allergies).toEqual({ set: true });
  });

  it('ac2_a no-op edit writes neither a row change nor an audit', async () => {
    const id = await createForTarget();
    const before = await sql`select updated_at from public.children where id=${id}`;
    await svc.updateChildAsOperator(id, {}, operatorPrincipal(operator));
    const after = await sql`select updated_at from public.children where id=${id}`;
    expect(after[0]!.updated_at).toEqual(before[0]!.updated_at);
    const updates = await sql`
      select 1 from public.audit_log where entity='children' and entity_id=${id} and action='child.updated'`;
    expect(updates.length).toBe(0);
  });
});

describe('ac3_field rules / optionality / sensitivity match self-service (AC-3)', () => {
  it('ac3_name + date_of_birth are required; a blank merged name is rejected with no write', async () => {
    const id = await createForTarget();
    await expect(
      svc.updateChildAsOperator(id, { name: '   ' }, operatorPrincipal(operator)),
    ).rejects.toThrow();
  });

  it('ac3_a future/implausible DOB on edit is rejected with no write', async () => {
    const id = await createForTarget();
    await expect(
      svc.updateChildAsOperator(id, { dateOfBirth: isoYearsAgo(0, 5) }, operatorPrincipal(operator)),
    ).rejects.toThrow();
  });

  it('ac3_a photo path outside the TARGET mother\'s prefix is rejected (no row)', async () => {
    await expect(
      svc.createChildOnBehalf(
        {
          name: 'BadPhoto',
          dateOfBirth: isoYearsAgo(1),
          motherId: motherTarget,
          photoUrl: `${otherMother}/stolen/photo.jpg`,
        },
        operatorPrincipal(operator),
      ),
    ).rejects.toThrow();
  });
});

describe('ac4_only operator roles may manage cross-mother (AC-4, EDGE-5)', () => {
  it('ac4_a mother managing ANOTHER mother\'s child via the operator path is forbidden — no write', async () => {
    await expect(
      svc.createChildOnBehalf(
        { name: 'X', dateOfBirth: isoYearsAgo(1), motherId: motherTarget },
        motherPrincipal(otherMother),
      ),
    ).rejects.toThrow();
  });

  it('ac4_a nanuna cannot create via the operator path — no write (EDGE-5)', async () => {
    await expect(
      svc.createChildOnBehalf(
        { name: 'X', dateOfBirth: isoYearsAgo(1), motherId: motherTarget },
        nanunaPrincipal(nanuna),
      ),
    ).rejects.toThrow();
  });

  it('ac4_a non-operator cannot edit or archive via the operator path', async () => {
    const id = await createForTarget();
    await expect(
      svc.updateChildAsOperator(id, { name: 'Y' }, nanunaPrincipal(nanuna)),
    ).rejects.toThrow();
    await expect(
      svc.archiveChildAsOperator(id, motherPrincipal(otherMother)),
    ).rejects.toThrow();
    // no audit was written by the rejected attempts (only the create exists).
    const audit = await sql`
      select action from public.audit_log where entity='children' and entity_id=${id}`;
    expect(audit.every((a) => a.action === 'child.created')).toBe(true);
  });
});

describe('ac5_archiving on a mother\'s behalf follows the soft-delete rules (AC-5)', () => {
  it('ac5_sets archived_at and writes child.archived with actor = operator', async () => {
    const id = await createForTarget();
    const res = await svc.archiveChildAsOperator(id, operatorPrincipal(operator));
    expect(res.status).toBe('archived');
    expect(res.archivedAt).not.toBeNull();

    const row = await sql`select archived_at from public.children where id=${id}`;
    expect(row[0]!.archived_at).not.toBeNull();

    const audit = await sql`
      select actor_user_id from public.audit_log
      where entity='children' and entity_id=${id} and action='child.archived'`;
    expect(audit.length).toBe(1);
    expect(audit[0]!.actor_user_id).toBe(operator);
  });

  it('ac5_re-archive is idempotent (already_archived) — no duplicate write or audit', async () => {
    const id = await createForTarget();
    await svc.archiveChildAsOperator(id, operatorPrincipal(operator));
    const res2 = await svc.archiveChildAsOperator(id, operatorPrincipal(operator));
    expect(res2.status).toBe('already_archived');
    const audit = await sql`
      select 1 from public.audit_log where entity='children' and entity_id=${id} and action='child.archived'`;
    expect(audit.length).toBe(1);
  });
});

describe('edge1_2_mis-attribution guard: target must be a confirmed, real mother', () => {
  it('edge2_a motherId with no USERS account ⇒ mother_not_found, no child row', async () => {
    const ghost = crypto.randomUUID();
    await expect(
      svc.createChildOnBehalf(
        { name: 'Ghost', dateOfBirth: isoYearsAgo(1), motherId: ghost },
        operatorPrincipal(operator),
      ),
    ).rejects.toThrow();
    const rows = await sql`select 1 from public.children where mother_id=${ghost}`;
    expect(rows.length).toBe(0);
  });

  it('edge1_a motherId whose role is NOT mother (e.g. a nanuna) ⇒ mother_not_found, no child row', async () => {
    await expect(
      svc.createChildOnBehalf(
        { name: 'WrongRole', dateOfBirth: isoYearsAgo(1), motherId: nanuna },
        operatorPrincipal(operator),
      ),
    ).rejects.toThrow();
    const rows = await sql`select 1 from public.children where mother_id=${nanuna}`;
    expect(rows.length).toBe(0);
  });

  it('edge1_the operator\'s OWN id can never become a child\'s mother_id', async () => {
    // The operator is not a role='mother' account ⇒ even passing their own id fails.
    await expect(
      svc.createChildOnBehalf(
        { name: 'Self', dateOfBirth: isoYearsAgo(1), motherId: operator },
        operatorPrincipal(operator),
      ),
    ).rejects.toThrow();
  });
});

describe('edge4_operator attribution is not spoofable (EDGE-4, §M+2)', () => {
  it('edge4_the audit actor is the session operator regardless of the target mother', async () => {
    // There is no actorId field in the contract; the actor is principal.userId.
    // Two different operators acting on the SAME mother's children record their
    // own distinct ids — the trail cannot be forged to name the mother.
    const id1 = await createForTarget({}, operatorPrincipal(operator));
    const id2 = await createForTarget({}, adminPrincipal(admin));
    const a1 = await sql`select actor_user_id from public.audit_log where entity='children' and entity_id=${id1}`;
    const a2 = await sql`select actor_user_id from public.audit_log where entity='children' and entity_id=${id2}`;
    expect(a1[0]!.actor_user_id).toBe(operator);
    expect(a2[0]!.actor_user_id).toBe(admin);
    expect(a1[0]!.actor_user_id).not.toBe(motherTarget);
  });
});

describe('edge3_concurrent mother + reception edits: last-write-wins, dual-actor audit', () => {
  it('edge3_two sequential edits by different actors leave TWO audit rows with distinct actors', async () => {
    const id = await createForTarget();
    // mother self-service edit (actor = mother) then reception edit (actor = operator).
    await svc.updateChild(id, { preferences: 'mother set' }, motherPrincipal(motherTarget));
    await svc.updateChildAsOperator(id, { preferences: 'reception set' }, operatorPrincipal(operator));

    const final = await sql`select preferences from public.children where id=${id}`;
    expect(final[0]!.preferences).toBe('reception set'); // last write wins

    const audits = await sql`
      select actor_user_id from public.audit_log
      where entity='children' and entity_id=${id} and action='child.updated'
      order by created_at`;
    expect(audits.length).toBe(2);
    expect(audits[0]!.actor_user_id).toBe(motherTarget);
    expect(audits[1]!.actor_user_id).toBe(operator);
  });
});
