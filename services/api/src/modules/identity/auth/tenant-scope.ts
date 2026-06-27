import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../../db/client.js';
import { ForbiddenAuthzException } from './authz.exception.js';
import type { Principal } from './principal.js';

export interface TenantFilter {
  column: 'mother_id';
  value: string;
}

/**
 * The IDOR defense (D-1 / AC-1 / AC-5). Every tenant-owned read/write routes
 * through this so scope is ALWAYS the session-derived `mother_id`, never a
 * client-supplied id.
 *
 * The app-layer scope is the first line; Postgres RLS (this story's migration)
 * is the backstop so a forgotten scope still cannot leak (D-3).
 */
@Injectable()
export class TenantScopeService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * The tenant predicate for a mother-owned resource. Throws Forbidden for a
   * staff principal (no tenant root of their own) — staff use role-scoped reads,
   * not the mother tenant filter.
   */
  tenantFilter(principal: Principal): TenantFilter {
    if (principal.role !== 'mother' || !principal.motherId) {
      throw new ForbiddenAuthzException();
    }
    return { column: 'mother_id', value: principal.motherId };
  }

  /**
   * Resolve the effective scope, IGNORING any client-supplied mother_id (AC-5).
   * The client value is never used to widen — it is only a no-op when present.
   */
  resolveScope(principal: Principal, _opts?: { clientMotherId?: string }): TenantFilter {
    return this.tenantFilter(principal);
  }

  /**
   * A client-supplied mother_id that DIFFERS from the session's can never widen
   * access (AC-5). A differing id is rejected; a matching id is accepted.
   */
  assertClientScopeNotWidened(principal: Principal, clientMotherId: string): void {
    if (principal.motherId !== clientMotherId) throw new ForbiddenAuthzException();
  }

  /**
   * Ownership re-check for a by-id fetch (EDGE-1). A foreign row and a missing
   * row throw the SAME ForbiddenAuthzException — knowing a valid id is never
   * sufficient, and there is no enumeration oracle.
   */
  assertOwned(row: { motherId: string } | null, principal: Principal): asserts row {
    if (!row || row.motherId !== principal.motherId) throw new ForbiddenAuthzException();
  }

  /**
   * Nanuna care scope (AC-2 / EDGE-3): a child is resolvable ONLY via an
   * `in_care` CUSTODY_RECORDS row assigned to her. Access ends at release.
   *
   * The CUSTODY_RECORDS table is owned by the childcare story and may not exist
   * yet; this helper FAILS CLOSED (Forbidden) when no in_care assignment is
   * resolvable. When the table lands, the canonical RLS template (see
   * {@link nanunaCareScopeSqlTemplate}) enforces the same join at the data
   * boundary.
   */
  async assertNanunaAssigned(childId: string, principal: Principal): Promise<void> {
    if (principal.role !== 'nanuna') throw new ForbiddenAuthzException();
    let assigned = false;
    try {
      const rows = await this.db.execute(sql`
        select 1
        from custody_records c
        where c.child_id = ${childId}
          and c.nanuna_id = ${principal.userId}
          and c.status = 'in_care'
        limit 1
      `);
      assigned = Array.isArray(rows) ? rows.length > 0 : (rows as { rows?: unknown[] }).rows?.length
        ? true
        : false;
    } catch {
      // table not yet created (childcare story) ⇒ nothing is assignable ⇒ deny.
      assigned = false;
    }
    if (!assigned) throw new ForbiddenAuthzException();
  }

  /**
   * The canonical in_care custody RLS policy template (the reusable deliverable,
   * D-3). The childcare story attaches it to CHILDREN when that table is created.
   */
  nanunaCareScopeSqlTemplate(): string {
    return [
      'USING (exists (select 1 from custody_records c',
      '               where c.child_id = children.id',
      "                 and c.nanuna_id = auth.uid()",
      "                 and c.status = 'in_care'))",
    ].join('\n');
  }
}
