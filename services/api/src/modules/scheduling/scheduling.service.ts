import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { services, type ServiceRow } from '../../db/schema/services.js';
import type { Principal } from '../identity/auth/index.js';
import {
  type CreateServiceRequest,
  type EditableServiceFields,
  type ListServicesResponse,
  type ListStatus,
  type Service,
  type UpdateServiceRequest,
  diffServiceForAudit,
} from './dto/service.dto.js';

/**
 * scheduling — service catalog (us_service_catalog).
 *
 * Thin CRUD over public.services, the treatment catalog every booking selects
 * from. Authorization is reception_admin/admin only (the controller RolesGuard is
 * the boundary; RLS in migration 0007 is the data-layer backstop, D-3). Two locked
 * rules:
 *   - DELETE = DEACTIVATE (active = false) — never a hard delete, because
 *     BOOKINGS.service_id references the row (D-1, EDGE-3).
 *   - Catalog edits NEVER re-price existing bookings (D-2) — the `service`
 *     LINE_ITEM is priced at render by billing (cross-service, OOS-4). This
 *     service only writes the catalog row; it never reads or touches BOOKINGS.
 *
 * Every create / update / deactivate / reactivate writes an AUDIT_LOG row with
 * before/after (§M+2), in the SAME transaction as the mutation. The audit actor
 * is the authenticated operator (principal.userId, from the session) — never a
 * client-supplied id. price_gel is tetri (integer minor units, §M+1).
 *
 * SERVICES is a GLOBAL catalog (not a per-mother tenant table), so there is no
 * row-level mother scoping here — the only access boundary is the operator role
 * (guard + RLS). Any authenticated user may read the active set (the booking form
 * source, AC-4).
 */
@Injectable()
export class SchedulingService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-1 + EDGE-1/EDGE-2. Create a service with active = true. price_gel is
   * stored as given (tetri, VAT-inclusive). Insert + service.created audit are
   * ONE transaction so an audit failure rolls back the create (no unaudited
   * catalog write).
   */
  async create(input: CreateServiceRequest, operator: Principal): Promise<Service> {
    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(services)
        .values({
          // Normalize the name (the Zod .trim() transforms only when parsed via
          // the pipe; the service trims too so a direct caller can't store
          // surrounding whitespace and the booking list shows a clean name).
          name: input.name.trim(),
          category: input.category,
          defaultDurationMin: input.defaultDurationMin,
          priceGel: input.priceGel,
        })
        .returning();

      const svc = row!;

      // §M+2 audit — actor = the operator; before = null, after = the new row.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'service.created',
        entity: 'services',
        entityId: svc.id,
        before: null,
        after: this.auditSnapshot(svc),
      });

      return svc;
    });

    return this.toResponse(created);
  }

  /**
   * GET list. status=active (default) returns only active rows — the booking
   * form source (AC-4); inactive only inactive; all both. Ordered by name for a
   * stable catalog view.
   */
  async list(status: ListStatus): Promise<ListServicesResponse> {
    const where =
      status === 'all'
        ? undefined
        : eq(services.active, status === 'active');
    const rows = await this.db
      .select()
      .from(services)
      .where(where)
      .orderBy(asc(services.name));
    return { services: rows.map((r) => this.toResponse(r)) };
  }

  /**
   * AC-2 + EDGE-4. Partial edit of name / category / default_duration_min /
   * price_gel. Within ONE transaction: lock + read the row, compute the
   * field-level diff, and if anything changed, UPDATE + bump updated_at and write
   * a service.updated AUDIT_LOG row whose before/after cover only the changed
   * fields (§M+2). A patch with no real change is a true no-op (no write, no
   * audit). Existing BOOKINGS are NEVER touched — the catalog price is a current
   * default only; in-flight bookings are priced at render by billing (D-2).
   * A missing id ⇒ 404 with no audit.
   */
  async update(
    id: string,
    input: UpdateServiceRequest,
    operator: Principal,
  ): Promise<Service> {
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(services)
        .where(eq(services.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      const before: EditableServiceFields = this.editableFields(row);
      const after: EditableServiceFields = {
        name: input.name === undefined ? before.name : input.name.trim(),
        category: input.category ?? before.category,
        defaultDurationMin: input.defaultDurationMin ?? before.defaultDurationMin,
        priceGel: input.priceGel ?? before.priceGel,
      };

      const diff = diffServiceForAudit(before, after);

      // True no-op: nothing changed ⇒ no row write, no audit.
      if (diff.changedFields.length === 0) return row;

      const [next] = await tx
        .update(services)
        .set({
          name: after.name,
          category: after.category,
          defaultDurationMin: after.defaultDurationMin,
          priceGel: after.priceGel,
          updatedAt: new Date(),
        })
        .where(eq(services.id, id))
        .returning();

      // §M+2 audit — every field-changing edit writes service.updated; before/
      // after limited to changed fields, actor = the operator.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'service.updated',
        entity: 'services',
        entityId: id,
        before: diff.before,
        after: diff.after,
      });

      return next!;
    });

    return this.toResponse(updated);
  }

  /**
   * AC-3 + EDGE-3. Deactivate (soft-delete): set active = false; NEVER a physical
   * delete (D-1), so historical BOOKINGS keep their service_id and remain valid.
   * In ONE transaction: lock + read, idempotent if already inactive (no second
   * write, no duplicate audit), else flip + write a service.deactivated audit
   * (active → inactive, a status mutation, §M+2). A missing id ⇒ 404.
   */
  async deactivate(id: string, operator: Principal): Promise<Service> {
    return this.setActive(id, false, 'service.deactivated', operator);
  }

  /**
   * AC-5. Reactivate: set active = true (inactive → active); write a
   * service.reactivated audit (§M+2). Idempotent if already active. A missing
   * id ⇒ 404. The service reappears in the bookable list.
   */
  async reactivate(id: string, operator: Principal): Promise<Service> {
    return this.setActive(id, true, 'service.reactivated', operator);
  }

  /**
   * Shared active-flag transition for (de)activate. Lock the row, no-op if the
   * flag is already at the target (idempotent — no duplicate audit), else flip +
   * bump updated_at + write the status-change audit in the SAME transaction.
   */
  private async setActive(
    id: string,
    target: boolean,
    action: 'service.deactivated' | 'service.reactivated',
    operator: Principal,
  ): Promise<Service> {
    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(services)
        .where(eq(services.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      // Idempotent: already at the target state ⇒ no write, no duplicate audit.
      if (row.active === target) return row;

      const [next] = await tx
        .update(services)
        .set({ active: target, updatedAt: new Date() })
        .where(eq(services.id, id))
        .returning();

      // §M+2 audit — status mutation (active → inactive / inactive → active).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action,
        entity: 'services',
        entityId: id,
        before: { active: row.active },
        after: { active: target },
      });

      return next!;
    });

    return this.toResponse(result);
  }

  /** Extract the mutable (diffable) fields from a row for audit diffing. */
  private editableFields(row: ServiceRow): EditableServiceFields {
    return {
      name: row.name,
      category: row.category,
      defaultDurationMin: row.defaultDurationMin,
      priceGel: row.priceGel,
    };
  }

  /** Full row snapshot for a create audit (§M+2). Catalog data is non-sensitive. */
  private auditSnapshot(row: ServiceRow): Record<string, unknown> {
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      defaultDurationMin: row.defaultDurationMin,
      priceGel: row.priceGel,
      active: row.active,
    };
  }

  private toResponse(row: ServiceRow): Service {
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      defaultDurationMin: row.defaultDurationMin,
      priceGel: row.priceGel,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
