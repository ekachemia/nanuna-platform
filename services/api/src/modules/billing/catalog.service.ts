import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { catalogItems, type CatalogItemRow } from '../../db/schema/catalog-items.js';
import type { Principal } from '../identity/auth/index.js';
import {
  type CatalogItemDto,
  type CreateCatalogItemRequest,
  type EditableCatalogItemFields,
  type ListCatalogItemsResponse,
  type UpdateCatalogItemRequest,
  diffCatalogItemForAudit,
} from './dto/catalog-item.dto.js';

/**
 * billing — café/retail catalog (us_cafe_retail_catalog).
 *
 * Thin CRUD over public.catalog_items, the café/retail SKU price list reception
 * posts to a tab (§9, §M+1). Authorization is reception_admin/admin only (the
 * controller RolesGuard is the boundary; RLS in migration 0012 is the data-layer
 * backstop). Two locked rules:
 *   - DELETE = DEACTIVATE (active = false) — never a hard delete, because
 *     LINE_ITEMS.source_ref references the row (D-2, EDGE-1). The same PATCH with
 *     { active: true } reactivates the same row (EDGE-2).
 *   - Price edits are NON-RETROACTIVE (D-3) — already-posted line_items keep the
 *     amount_gel snapshotted at post time (enforced in us_post_charges). This
 *     service only writes the catalog row; it never reads or touches line_items.
 *
 * Every create / content-edit / deactivate / reactivate writes an AUDIT_LOG row
 * with before/after (§M+2), in the SAME transaction as the mutation. The audit
 * actor is the authenticated operator (principal.userId, from the session) —
 * never a client-supplied id. price_gel is tetri (integer minor units, §M+1).
 *
 * CATALOG_ITEMS is a GLOBAL catalog (not a per-mother tenant table), so there is
 * no row-level mother scoping here — the only access boundary is the operator
 * role (guard + RLS), the same shape as SERVICES.
 */
@Injectable()
export class CatalogService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-1 + EDGE-4. Create a catalog item with active = true. price_gel is stored
   * as given (tetri, VAT-inclusive). Insert + catalog_item.created audit are ONE
   * transaction so an audit failure rolls back the create (no unaudited write).
   */
  async create(input: CreateCatalogItemRequest, operator: Principal): Promise<CatalogItemDto> {
    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(catalogItems)
        .values({
          kind: input.kind,
          // Normalize the name so a direct caller can't store surrounding
          // whitespace and the picker shows a clean name.
          name: input.name.trim(),
          priceGel: input.priceGel,
        })
        .returning();

      const item = row!;

      // §M+2 audit — actor = the operator; before = null, after = the new row.
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
        action: 'catalog_item.created',
        entity: 'catalog_items',
        entityId: item.id,
        before: null,
        after: this.auditSnapshot(item),
      });

      return item;
    });

    return this.toResponse(created);
  }

  /**
   * GET list. active=true returns only active rows — the us_post_charges picker
   * source (AC-4); active=false only inactive; omitted returns active + inactive
   * (the management list, for reactivation). Ordered by name for a stable view.
   */
  async list(active: boolean | undefined): Promise<ListCatalogItemsResponse> {
    const where = active === undefined ? undefined : eq(catalogItems.active, active);
    const rows = await this.db
      .select()
      .from(catalogItems)
      .where(where)
      .orderBy(asc(catalogItems.name));
    return { catalogItems: rows.map((r) => this.toResponse(r)) };
  }

  /**
   * AC-2 + AC-3 + EDGE-1/EDGE-2. Partial PATCH of name / priceGel / active. In
   * ONE transaction: lock + read the row, then apply two independent kinds of
   * change, each audited separately (§M+2):
   *   - a content edit (name / priceGel) ⇒ catalog_item.updated (before/after
   *     limited to the changed fields). A patch with no real content change is a
   *     content no-op (no updated audit).
   *   - an active flip ⇒ catalog_item.deactivated (active → inactive, D-2) or
   *     catalog_item.reactivated (inactive → active, EDGE-2). Idempotent: an
   *     already-target flag writes no audit.
   * Deactivation is a SOFT mark; the row is NEVER deleted, so historical
   * LINE_ITEMS.source_ref stays valid (EDGE-1). Price edits are non-retroactive:
   * this service never touches line_items (D-3). A missing id ⇒ 404, no audit.
   */
  async update(
    id: string,
    input: UpdateCatalogItemRequest,
    operator: Principal,
  ): Promise<CatalogItemDto> {
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(catalogItems)
        .where(eq(catalogItems.id, id))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      let current = row;

      // --- Content edit (name / priceGel): catalog_item.updated (AC-2). --------
      const before: EditableCatalogItemFields = this.editableFields(current);
      const after: EditableCatalogItemFields = {
        name: input.name === undefined ? before.name : input.name.trim(),
        priceGel: input.priceGel ?? before.priceGel,
      };
      const diff = diffCatalogItemForAudit(before, after);

      if (diff.changedFields.length > 0) {
        const [next] = await tx
          .update(catalogItems)
          .set({ name: after.name, priceGel: after.priceGel, updatedAt: new Date() })
          .where(eq(catalogItems.id, id))
          .returning();

        // §M+2 audit — content edit; before/after limited to changed fields.
        await tx.insert(auditLog).values({
          actorUserId: operator.userId,
          action: 'catalog_item.updated',
          entity: 'catalog_items',
          entityId: id,
          before: diff.before,
          after: diff.after,
        });

        current = next!;
      }

      // --- Active flip (deactivate / reactivate): status mutation (AC-3/EDGE-2).
      // Idempotent — a flag already at the target writes nothing, no duplicate
      // audit. Soft only: no DELETE, so LINE_ITEMS.source_ref stays valid.
      if (input.active !== undefined && input.active !== current.active) {
        const target = input.active;
        const [next] = await tx
          .update(catalogItems)
          .set({ active: target, updatedAt: new Date() })
          .where(eq(catalogItems.id, id))
          .returning();

        await tx.insert(auditLog).values({
          actorUserId: operator.userId,
          action: target ? 'catalog_item.reactivated' : 'catalog_item.deactivated',
          entity: 'catalog_items',
          entityId: id,
          before: { active: current.active },
          after: { active: target },
        });

        current = next!;
      }

      return current;
    });

    return this.toResponse(updated);
  }

  /** Extract the mutable content (diffable) fields from a row for audit diffing. */
  private editableFields(row: CatalogItemRow): EditableCatalogItemFields {
    return { name: row.name, priceGel: row.priceGel };
  }

  /** Full row snapshot for a create audit (§M+2). Catalog data is non-sensitive. */
  private auditSnapshot(row: CatalogItemRow): Record<string, unknown> {
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      priceGel: row.priceGel,
      active: row.active,
    };
  }

  private toResponse(row: CatalogItemRow): CatalogItemDto {
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      priceGel: row.priceGel,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
