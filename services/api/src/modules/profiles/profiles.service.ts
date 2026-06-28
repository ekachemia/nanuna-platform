import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { children, type ChildRow } from '../../db/schema/children.js';
import type { Principal } from '../identity/auth/index.js';
import { TenantScopeService } from '../identity/auth/index.js';
import {
  type ChildResponse,
  type CreateChildRequest,
  type ListChildrenResponse,
  redactChildForAudit,
} from './dto/child.dto.js';

/**
 * profiles — child profiles (us_create_child_profile).
 *
 * Create inserts a public.children row owned by the AUTHENTICATED mother
 * (mother_id := auth.uid(), §3 / D-2) — never a body-supplied id — and writes a
 * child.created AUDIT_LOG row with the sensitive fields (allergies, medical_notes,
 * photo_url) REDACTED (§M+2). The insert + audit run in ONE transaction so an
 * audit failure rolls back the create (no unaudited sensitive write).
 *
 * Tenant scope is enforced twice (D-3): this service derives mother_id from the
 * Principal (via TenantScopeService) for every read/write, and Postgres RLS on
 * public.children (migration 0006) backstops it.
 */
@Injectable()
export class ProfilesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly tenantScope: TenantScopeService,
  ) {}

  /**
   * AC-1/AC-2/AC-5. Create a child for the calling mother. mother_id comes from
   * the session (tenantFilter throws Forbidden for a non-mother principal). A
   * supplied photoUrl must be a path under the caller's own prefix (defence
   * against pointing at another mother's object). Insert + child.created audit
   * are one transaction.
   */
  async createChild(input: CreateChildRequest, principal: Principal): Promise<ChildResponse> {
    // mother_id := auth.uid() — session-derived, never the body (§3, D-2).
    const { value: motherId } = this.tenantScope.tenantFilter(principal);

    // A supplied photo path MUST live under the caller's own prefix
    // ("<mother_id>/..."); reject a pointer at another mother's object (tenancy
    // / Storage RLS). Photo is optional — absence is fine (AC-1, EDGE-3).
    if (input.photoUrl !== undefined) {
      this.assertOwnPhotoPath(input.photoUrl, motherId);
    }

    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(children)
        .values({
          motherId,
          name: input.name,
          dateOfBirth: input.dateOfBirth,
          allergies: input.allergies ?? null,
          medicalNotes: input.medicalNotes ?? null,
          specialNeeds: input.specialNeeds ?? null,
          preferences: input.preferences ?? null,
          photoUrl: input.photoUrl ?? null,
        })
        .returning();

      const child = row!;

      // §M+2 audit — actor = the mother; sensitive fields REDACTED. Same
      // transaction as the insert: an audit failure rolls back the create.
      await tx.insert(auditLog).values({
        actorUserId: motherId,
        action: 'child.created',
        entity: 'children',
        entityId: child.id,
        before: null,
        after: redactChildForAudit({
          id: child.id,
          motherId: child.motherId,
          name: child.name,
          dateOfBirth: child.dateOfBirth,
          allergies: child.allergies,
          medicalNotes: child.medicalNotes,
          specialNeeds: child.specialNeeds,
          preferences: child.preferences,
          photoUrl: child.photoUrl,
        }),
      });

      return child;
    });

    return this.toResponse(created);
  }

  /**
   * AC-1/AC-3. List the calling mother's ACTIVE children, scoped by the
   * session-derived mother_id (never a client value). archived_at IS NULL uses
   * the active-children partial index.
   */
  async listChildren(principal: Principal): Promise<ListChildrenResponse> {
    const { value: motherId } = this.tenantScope.tenantFilter(principal);
    const rows = await this.db
      .select()
      .from(children)
      .where(and(eq(children.motherId, motherId), isNull(children.archivedAt)))
      .orderBy(desc(children.createdAt));
    return { children: rows.map((r) => this.toResponse(r)) };
  }

  /** A photoUrl must be "<motherId>/..." — i.e. the caller's own prefix. */
  private assertOwnPhotoPath(photoUrl: string, motherId: string): void {
    const firstSegment = photoUrl.split('/')[0];
    if (firstSegment !== motherId) {
      throw new BadRequestException({
        status: 'validation_error',
        errors: { photoUrl: 'must be a path under your own prefix' },
      });
    }
  }

  private toResponse(row: ChildRow): ChildResponse {
    return {
      id: row.id,
      motherId: row.motherId,
      name: row.name,
      dateOfBirth: row.dateOfBirth,
      allergies: row.allergies,
      medicalNotes: row.medicalNotes,
      specialNeeds: row.specialNeeds,
      preferences: row.preferences,
      photoUrl: row.photoUrl,
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
