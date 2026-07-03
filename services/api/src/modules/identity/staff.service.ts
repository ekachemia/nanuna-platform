import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { users } from '../../db/schema/users.js';
import { SUPABASE_ADMIN } from './supabase-admin.js';
import type {
  AppRole,
  ChangeRoleRequest,
  ChangeRoleResult,
  CreateStaffRequest,
  CreateStaffResult,
  OperatorRole,
  SetStaffPasswordRequest,
  SetStaffPasswordResult,
  StaffUser,
  ListStaffResponse,
} from './dto/staff.dto.js';

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set — see services/api/.env.example`);
  return v;
}

/**
 * identity — admin staff provisioning + role change (us_staff_accounts).
 *
 * Staff (reception_admin, nanuna) are PROVISIONED by an admin via the Supabase
 * Auth admin invite flow, NEVER self-signed-up (spec D-2). The admin supplies an
 * email + a target operator role; the server sets the role server-side into
 * app_metadata (mirrored to public.users by handle_new_user()), Supabase emails
 * the invite via Resend, and the invitee sets their own password via the link —
 * the admin never sees it (D-2).
 *
 * Authorization ("only an admin", AC-3) is enforced by the AdminGuard from
 * us_role_access_control at the controller; this service is not the authz gate.
 *
 * The plaintext staff password is set only by the invitee via Supabase; it is
 * never typed by the admin, never persisted by us, never logged, never written to
 * AUDIT_LOG (D-2/D-3, §M+2).
 */
@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  /** Factory for a fresh anon client — used for the invite set-password flow
   * (verifyOtp(invite) + updateUser on the SAME client). Injectable so logic
   * tests pass the in-memory fake (no network → no GoTrue 429 flake). */
  private readonly anonFactory: () => SupabaseClient;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SUPABASE_ADMIN) private readonly supabase: SupabaseClient,
    @Optional() anonFactory?: () => SupabaseClient,
  ) {
    this.anonFactory =
      anonFactory ??
      (() =>
        createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_PUBLISHABLE_KEY'), {
          auth: { autoRefreshToken: false, persistSession: false },
        }));
  }

  /**
   * AC-1 / EDGE-1 / EDGE-2. `email` arrives normalized (trim + lowercase) and
   * `role` constrained to {reception_admin, nanuna} by the Zod contract. Pre-check
   * the email (EDGE-1), invite via the admin API with the role in app_metadata,
   * ensure the public.users mirror carries the server-set role, and audit the
   * permission event. `actorAdminId` is the authenticated admin (audit actor).
   */
  async createStaff(input: CreateStaffRequest, actorAdminId: string): Promise<CreateStaffResult> {
    const { email, role } = input;

    // EDGE-1: explicit duplicate-email check against the public.users mirror
    // (citext → case-insensitive; email already normalized). The unique index is
    // the hard backstop for the create-create race.
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      return { status: 'email_in_use' }; // no second row created
    }

    // Provision the unconfirmed auth.users row with the role set SERVER-SIDE into
    // app_metadata; Supabase emails the invite (Resend SMTP). The admin supplies
    // NO password — the invitee sets it via the link (D-2).
    const inviteApi = this.supabase.auth.admin as unknown as {
      inviteUserByEmail: (
        email: string,
        options?: { data?: Record<string, unknown>; app_metadata?: { role?: string } },
      ) => Promise<{ data: { user: { id: string } | null }; error: { message: string } | null }>;
    };
    const { data, error } = await inviteApi.inviteUserByEmail(email, {
      data: {},
      app_metadata: { role },
    });

    if (error || !data?.user) {
      // A concurrent create that won the unique race surfaces here as a duplicate.
      if (this.isDuplicateError(error?.message)) {
        return { status: 'email_in_use' };
      }
      throw new Error(`staff invite failed: ${error?.message ?? 'no user returned'}`);
    }

    const userId = data.user.id;

    // Ensure the public.users mirror carries the server-set operator role. The
    // handle_new_user() trigger mirrors app_metadata.role (0005); this server-side
    // upsert is belt-and-braces against metadata-propagation timing and keeps the
    // role correct even if the trigger ran before metadata was visible. role is
    // written ONLY server-side here (service-role), never from client input.
    await this.db
      .insert(users)
      .values({ id: userId, email, role })
      .onConflictDoUpdate({
        target: users.id,
        set: { role, updatedAt: new Date() },
      });

    // §M+2 permission event: staff.account_created. actor = admin; target id +
    // assigned role. NEVER any password/token (none exists for the admin anyway).
    await this.writeAudit({
      actorUserId: actorAdminId,
      action: 'staff.account_created',
      entityId: userId,
      before: null,
      after: { targetUserId: userId, email, role },
    });

    const user: StaffUser = {
      id: userId,
      email,
      role,
      status: 'invite_pending',
      createdAt: new Date().toISOString(),
    };
    return { status: 'invited', user };
  }

  /**
   * AC-2 / EDGE-3. Driven by the emailed invite link's single-use token_hash. The
   * server exchanges it for a short-lived invite session (verifyOtp invite), sets
   * the new password on that session (updateUser), and audits completion. An
   * expired/used invite changes NO password (EDGE-3). The plaintext password is
   * only passed to Supabase; never persisted/logged/audited.
   */
  async setPassword(input: SetStaffPasswordRequest): Promise<SetStaffPasswordResult> {
    const { tokenHash, password } = input;

    // A throwaway client. verifyOtp(invite) consumes the single-use token_hash and
    // SETS the session on THIS client; the subsequent updateUser({password}) runs
    // under that grant on the same client (same pattern as us_mother_login reset).
    const invite = this.anonFactory();

    const { data: verified, error: verifyErr } = await invite.auth.verifyOtp({
      type: 'invite',
      token_hash: tokenHash,
    });
    if (verifyErr || !verified.session || !verified.user) {
      return { status: 'invite_expired_or_used' }; // EDGE-3 — no password change
    }
    const userId = verified.user.id;

    const { error: updErr } = await invite.auth.updateUser({ password });
    if (updErr) {
      return { status: 'invite_expired_or_used' };
    }

    await this.writeAudit({
      actorUserId: userId,
      action: 'staff.password_set',
      entityId: userId,
      before: null,
      after: { result: 'password_set' },
    });
    return { status: 'password_set' };
  }

  /**
   * AC-4 / EDGE-4. Change a staff member's role between operator roles. The
   * last-admin guard (EDGE-4 / D-5) serializes on the admin SET — not one
   * arbitrary row — so the cross-demotion race cannot reach zero admins. In ONE
   * transaction:
   *   1. lock the WHOLE admin set: SELECT id ... WHERE role='admin' FOR UPDATE
   *      (every admin row), so concurrent admin-touching writes serialize;
   *   2. read the target; not found ⇒ return without mutation;
   *   3. if demoting the target would drop the admin count below 1 ⇒
   *      last_admin_protected (no mutation);
   *   4. update public.users.role + audit before/after (§M+2).
   * The JWT claim (auth.users.app_metadata.role) is synced AFTER commit so the
   * next token refresh carries the new role (us_role_access_control EDGE-5).
   */
  async changeRole(
    targetUserId: string,
    input: ChangeRoleRequest,
    actorAdminId: string,
  ): Promise<ChangeRoleResult> {
    const newRole: OperatorRole = input.role;

    const outcome = await this.db.transaction(async (tx) => {
      // 1. Lock the ENTIRE admin set. This takes row locks on every current admin
      //    row, so two transactions that each touch an admin contend on overlapping
      //    locks and serialize; the second blocks until the first commits, then sees
      //    the reduced set. (Locking only the target row defeats the cross-demotion
      //    race — design-review F-1 / RISK-2.)
      const admins = await tx.execute(
        sql`SELECT id FROM public.users WHERE role = 'admin' FOR UPDATE`,
      );
      const adminIds = (admins as unknown as Array<{ id: string }>).map((r) => r.id);

      // 2. Read the target (separate from the admin set; it may or may not be one).
      const targetRows = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);
      if (targetRows.length === 0) {
        return { kind: 'not_found' as const };
      }
      const before = targetRows[0]!.role as AppRole;

      // No-op shape: changing an admin to an operator role IS a demotion; changing
      // a non-admin never affects the admin count.
      // 3. Last-admin guard: if the target is currently an admin and demoting it
      //    would leave zero admins, reject. (newRole is always an operator role per
      //    the schema, so any admin→newRole is a demotion.)
      const targetIsAdmin = adminIds.includes(targetUserId);
      if (targetIsAdmin && adminIds.length <= 1) {
        return { kind: 'last_admin_protected' as const };
      }

      // 4. Apply the role change + audit IN THE SAME TRANSACTION (the audit row is
      //    part of the mutation — same txn or neither).
      await tx
        .update(users)
        .set({ role: newRole, updatedAt: new Date() })
        .where(eq(users.id, targetUserId));

      await tx.insert(auditLog).values({
        actorUserId: actorAdminId,
        action: 'staff.role_changed',
        entity: 'users',
        entityId: targetUserId,
        before: { role: before },
        after: { role: newRole },
      });

      return { kind: 'role_changed' as const, from: before, to: newRole };
    });

    if (outcome.kind === 'not_found') return { status: 'not_found' };
    if (outcome.kind === 'last_admin_protected') return { status: 'last_admin_protected' };

    // Sync the JWT claim AFTER commit so the next token refresh carries the new
    // role (mid-session re-evaluation is us_role_access_control EDGE-5). Best-effort:
    // the durable source of truth (public.users.role) is already committed.
    try {
      const updateApi = this.supabase.auth.admin as unknown as {
        updateUserById: (
          id: string,
          attrs: { app_metadata?: { role?: string } },
        ) => Promise<{ error: { message: string } | null }>;
      };
      await updateApi.updateUserById(targetUserId, { app_metadata: { role: newRole } });
    } catch (e) {
      this.logger.error(`failed to sync app_metadata.role for ${targetUserId}: ${(e as Error).message}`);
    }

    return { status: 'role_changed', from: outcome.from, to: outcome.to };
  }

  /**
   * AC-3 support — the admin Staff list. Reads staff rows (all operator + admin
   * roles, excluding mothers) via the service-role client; the controller's
   * AdminGuard restricts the route to role=admin. Not tenant-scoped: staff are
   * org-wide, not owned by a mother (see context_pack — staff have no tenant root).
   */
  async listStaff(): Promise<ListStaffResponse> {
    const rows = await this.db
      .select({ id: users.id, email: users.email, role: users.role, createdAt: users.createdAt })
      .from(users)
      .where(sql`${users.role} <> 'mother'`);
    const staff: StaffUser[] = rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role as OperatorRole | 'admin',
      // status is best-effort here; the authoritative usable flag is auth.users
      // email_confirmed_at — not joined cross-schema. Listed as active by default.
      status: 'active',
      createdAt: r.createdAt.toISOString(),
    }));
    return { staff };
  }

  /** True when Supabase reports the email already exists (lost the unique race). */
  private isDuplicateError(message?: string): boolean {
    if (!message) return false;
    return /already (been )?registered|already exists|duplicate/i.test(message);
  }

  /** Insert a redacted audit row (service-role client; audit_log is service-role only). */
  private async writeAudit(row: {
    actorUserId: string | null;
    action: string;
    entityId: string | null;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }): Promise<void> {
    try {
      await this.db.insert(auditLog).values({
        actorUserId: row.actorUserId,
        action: row.action,
        entity: 'users',
        entityId: row.entityId,
        before: row.before,
        after: row.after,
      });
    } catch (e) {
      this.logger.error(`failed to write ${row.action} audit: ${(e as Error).message}`);
    }
  }
}
