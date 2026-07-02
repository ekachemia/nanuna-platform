import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { providers, type ProviderRow } from '../../db/schema/providers.js';
import type { Principal } from '../identity/auth/index.js';
import type { ListStatus } from './dto/service.dto.js';
import {
  type CreateProviderRequest,
  type EditableProviderFields,
  type ListProvidersResponse,
  type Provider,
  type UpdateProviderRequest,
  diffProviderForAudit,
} from './dto/provider.dto.js';

/**
 * scheduling — providers (us_providers_rooms).
 *
 * Thin CRUD over public.providers, one of the two bookable resources the
 * no-double-book exclusion constraints (§M+3.1) check against (enforcement in the
 * booking stories, OOS-4; this story owns the `active` flag). Authorization is
 * reception_admin/admin only (the controller RolesGuard is the boundary; RLS in
 * migration 0008 is the data-layer backstop). Locked rules:
 *   - DELETE = DEACTIVATE (active = false) — never a hard delete, because
 *     BOOKINGS.provider_id references the row (D-1). Deactivation NEVER
 *     cascade-cancels future bookings (EDGE-1) — this service never reads or
 *     touches BOOKINGS.
 *   - Duplicate display names are allowed (EDGE-3) — no unique constraint; rows
 *     are id-distinct.
 *
 * Every create / update / deactivate / reactivate writes an AUDIT_LOG row with
 * before/after (§M+2), in the SAME transaction as the mutation. The audit actor is
 * the authenticated operator (principal.userId, from the session) — never a
 * client-supplied id.
 *
 * PROVIDERS is a GLOBAL reference table (not a per-mother tenant table), so there
 * is no row-level mother scoping — the only access boundary is the operator role
 * (guard + RLS). Any authenticated user may read the active set (the booking form
 * source, AC-5). `category` is descriptive metadata in v1 (Q-1 / OOS-2).
 */
@Injectable()
export class ProvidersService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-1 + EDGE-2/EDGE-4. Create a provider with active = true. Insert +
   * provider.created audit are ONE transaction so an audit failure rolls back the
   * create (no unaudited resource write).
   */
  async create(input: CreateProviderRequest, operator: Principal): Promise<Provider> {
    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(providers)
        .values({
          // Trim so a direct caller can't store surrounding whitespace (the Zod
          // pipe already trims when parsed at the HTTP boundary).
          name: input.name.trim(),
          category: input.category,
        })
        .returning();

      const prov = row!;

      // §M+2 audit — actor = the operator; before = null, after = the new row.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'provider.created',
        entity: 'providers',
        entityId: prov.id,
        before: null,
        after: this.auditSnapshot(prov),
      });

      return prov;
    });

    return this.toResponse(created);
  }

  /**
   * GET list. status=active (default) returns only active rows — the booking form
   * source (AC-5); inactive only inactive; all both. Ordered by name for a stable
   * view.
   */
  async list(status: ListStatus): Promise<ListProvidersResponse> {
    const where =
      status === 'all' ? undefined : eq(providers.active, status === 'active');
    const rows = await this.db
      .select()
      .from(providers)
      .where(where)
      .orderBy(asc(providers.name));
    return { providers: rows.map((r) => this.toResponse(r)) };
  }

  /**
   * AC-3. Partial edit of name / category. Within ONE transaction: lock + read
   * the row, compute the field-level diff, and if anything changed, UPDATE + bump
   * updated_at and write a provider.updated AUDIT_LOG row whose before/after cover
   * only the changed fields (§M+2). A patch with no real change is a true no-op
   * (no write, no audit). A missing id ⇒ 404 with no audit.
   */
  async update(
    id: string,
    input: UpdateProviderRequest,
    operator: Principal,
  ): Promise<Provider> {
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(providers)
        .where(eq(providers.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      const before: EditableProviderFields = this.editableFields(row);
      const after: EditableProviderFields = {
        name: input.name === undefined ? before.name : input.name.trim(),
        category: input.category ?? before.category,
      };

      const diff = diffProviderForAudit(before, after);

      // True no-op: nothing changed ⇒ no row write, no audit.
      if (diff.changedFields.length === 0) return row;

      const [next] = await tx
        .update(providers)
        .set({ name: after.name, category: after.category, updatedAt: new Date() })
        .where(eq(providers.id, id))
        .returning();

      // §M+2 audit — before/after limited to changed fields, actor = the operator.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'provider.updated',
        entity: 'providers',
        entityId: id,
        before: diff.before,
        after: diff.after,
      });

      return next!;
    });

    return this.toResponse(updated);
  }

  /**
   * AC-4 + D-1. Deactivate (soft-delete): set active = false; NEVER a physical
   * delete, so historical + future BOOKINGS keep their provider_id and remain
   * valid. Does NOT cascade-cancel future bookings (EDGE-1). Idempotent if already
   * inactive. A missing id ⇒ 404.
   */
  async deactivate(id: string, operator: Principal): Promise<Provider> {
    return this.setActive(id, false, 'provider.deactivated', operator);
  }

  /**
   * AC-6. Reactivate: set active = true (inactive → active); write a
   * provider.reactivated audit (§M+2). Idempotent if already active. A missing
   * id ⇒ 404. The provider reappears in the bookable list.
   */
  async reactivate(id: string, operator: Principal): Promise<Provider> {
    return this.setActive(id, true, 'provider.reactivated', operator);
  }

  /**
   * Shared active-flag transition for (de)activate. Lock the row, no-op if the
   * flag is already at the target (idempotent — no duplicate audit), else flip +
   * bump updated_at + write the status-change audit in the SAME transaction.
   */
  private async setActive(
    id: string,
    target: boolean,
    action: 'provider.deactivated' | 'provider.reactivated',
    operator: Principal,
  ): Promise<Provider> {
    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(providers)
        .where(eq(providers.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      // Idempotent: already at the target state ⇒ no write, no duplicate audit.
      if (row.active === target) return row;

      const [next] = await tx
        .update(providers)
        .set({ active: target, updatedAt: new Date() })
        .where(eq(providers.id, id))
        .returning();

      // §M+2 audit — status mutation (active → inactive / inactive → active).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action,
        entity: 'providers',
        entityId: id,
        before: { active: row.active },
        after: { active: target },
      });

      return next!;
    });

    return this.toResponse(result);
  }

  /** Extract the mutable (diffable) fields from a row for audit diffing. */
  private editableFields(row: ProviderRow): EditableProviderFields {
    return { name: row.name, category: row.category };
  }

  /** Full row snapshot for a create audit (§M+2). Provider data is non-sensitive. */
  private auditSnapshot(row: ProviderRow): Record<string, unknown> {
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      active: row.active,
    };
  }

  private toResponse(row: ProviderRow): Provider {
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
