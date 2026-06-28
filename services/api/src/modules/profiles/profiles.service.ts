import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { children, type ChildRow } from '../../db/schema/children.js';
import type { Principal } from '../identity/auth/index.js';
import { TenantScopeService } from '../identity/auth/index.js';
import {
  type ArchiveChildResponse,
  type ChildResponse,
  type CreateChildRequest,
  type EditableChildFields,
  type ListChildrenResponse,
  type UpdateChildRequest,
  diffChildForAudit,
  isPlausibleDob,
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

  /**
   * AC-1/AC-2 + EDGE-1/EDGE-3/EDGE-4. Edit an owned, active child. The row is
   * scoped to the session mother_id (NEVER a client value, §3); a non-owned or
   * missing row throws NotFound with no disclosure (EDGE-1). The MERGED result
   * (current row + patch) is re-validated under the create rules — a patch that
   * would blank name or set an implausible DOB is rejected with no write (AC-1).
   *
   * Within ONE transaction: lock + read the row, compute the field-level diff,
   * and if anything changed, UPDATE + bump updated_at and write a `child.updated`
   * AUDIT_LOG row whose before/after cover only the changed fields with the
   * sensitive ones REDACTED (§M+2, AC-2 / EDGE-4). A patch with no real change is
   * a true no-op: no row write, no audit.
   */
  async updateChild(
    childId: string,
    input: UpdateChildRequest,
    principal: Principal,
  ): Promise<ChildResponse> {
    const { value: motherId } = this.tenantScope.tenantFilter(principal);

    // A supplied photo path must live under the caller's own prefix (tenancy /
    // Storage RLS) — same guard as create. null = clear, no path to check.
    if (input.photoUrl != null) {
      this.assertOwnPhotoPath(input.photoUrl, motherId);
    }

    const updated = await this.db.transaction(async (tx) => {
      // Lock + read the row scoped to the owner. FOR UPDATE keeps a concurrent
      // archive from racing the edit on the same row.
      const [row] = await tx
        .select()
        .from(children)
        .where(and(eq(children.id, childId), eq(children.motherId, motherId)))
        .for('update');

      // Not owned / not found ⇒ no disclosure (EDGE-1, §3).
      if (!row) throw new NotFoundException({ status: 'not_found' });

      const before: EditableChildFields = this.editableFields(row);

      // Merge the patch. `undefined` ⇒ keep current; `null` ⇒ clear (sensitive
      // fields only); a value ⇒ set. name/dateOfBirth are non-nullable in the
      // DTO so they can only be replaced, never cleared.
      const after: EditableChildFields = {
        name: input.name ?? before.name,
        dateOfBirth: input.dateOfBirth ?? before.dateOfBirth,
        allergies: input.allergies === undefined ? before.allergies : input.allergies,
        medicalNotes:
          input.medicalNotes === undefined ? before.medicalNotes : input.medicalNotes,
        specialNeeds:
          input.specialNeeds === undefined ? before.specialNeeds : input.specialNeeds,
        preferences:
          input.preferences === undefined ? before.preferences : input.preferences,
        photoUrl: input.photoUrl === undefined ? before.photoUrl : input.photoUrl,
      };

      // Re-validate the MERGED result under the create rules (AC-1).
      if (after.name.trim().length === 0) {
        throw new BadRequestException({
          status: 'validation_error',
          errors: { name: 'must not be blank' },
        });
      }
      if (!isPlausibleDob(after.dateOfBirth)) {
        throw new BadRequestException({
          status: 'validation_error',
          errors: { dateOfBirth: 'must be a past, plausible date' },
        });
      }

      const diff = diffChildForAudit(before, after);

      // True no-op: nothing changed ⇒ no row write, no audit. Return as-is.
      if (diff.changedFields.length === 0) return row;

      const [next] = await tx
        .update(children)
        .set({
          name: after.name,
          dateOfBirth: after.dateOfBirth,
          allergies: after.allergies,
          medicalNotes: after.medicalNotes,
          specialNeeds: after.specialNeeds,
          preferences: after.preferences,
          photoUrl: after.photoUrl,
          updatedAt: new Date(),
        })
        .where(eq(children.id, childId))
        .returning();

      // §M+2 audit — every field-changing edit writes child.updated (EDGE-3);
      // before/after limited to changed fields, sensitive values redacted (AC-2).
      await tx.insert(auditLog).values({
        actorUserId: motherId,
        action: 'child.updated',
        entity: 'children',
        entityId: childId,
        before: diff.before,
        after: diff.after,
      });

      return next!;
    });

    return this.toResponse(updated);
  }

  /**
   * AC-3/AC-4/AC-5 + EDGE-1/EDGE-2. Archive (soft-delete) an owned child: set
   * archived_at, never physically delete, so CUSTODY_RECORDS / LINE_ITEMS history
   * still resolves (D-1). Archived rows drop out of the active list (AC-4, via the
   * archived_at IS NULL partial index used by listChildren).
   *
   * In ONE transaction, in this exact order (tech.md §Proposed Approach):
   *   1. SELECT ... FROM public.children WHERE id=:child AND mother_id=auth.uid()
   *      FOR UPDATE — the serialization point shared with the childcare check-in
   *      path (us_child_checkin_assign), and the EDGE-1 ownership gate.
   *   2. If archived_at IS NOT NULL ⇒ idempotent no-op (already_archived) — no
   *      second write, no duplicate audit (EDGE-2).
   *   3. In-care guard (AC-5): refuse if an open `in_care` CUSTODY_RECORD exists.
   *      See {@link hasOpenCustody} for the FORWARD-COMPATIBLE handling while the
   *      childcare table does not yet exist.
   *   4. Otherwise set archived_at = now(), write a `child.archived` audit row
   *      (actor = mother, §M+2 — a status mutation), return archived.
   */
  async archiveChild(childId: string, principal: Principal): Promise<ArchiveChildResponse> {
    const { value: motherId } = this.tenantScope.tenantFilter(principal);

    return this.db.transaction(async (tx) => {
      // 1. Lock + own-scope the row. The FOR UPDATE here is half of the
      //    cooperating lock that serializes archive ∥ check-in (NFR-2 / D-5):
      //    us_child_checkin_assign MUST take FOR UPDATE on this SAME children row
      //    and assert archived_at IS NULL before inserting its custody row.
      const [row] = await tx
        .select({ id: children.id, archivedAt: children.archivedAt })
        .from(children)
        .where(and(eq(children.id, childId), eq(children.motherId, motherId)))
        .for('update');

      // Not owned / not found ⇒ no disclosure (EDGE-1, §3).
      if (!row) throw new NotFoundException({ status: 'not_found' });

      // 2. Idempotent re-archive (EDGE-2): no second write, no duplicate audit.
      if (row.archivedAt) {
        return {
          status: 'already_archived' as const,
          childId,
          archivedAt: row.archivedAt.toISOString(),
        };
      }

      // 3. In-care guard (AC-5), evaluated UNDER the children-row lock so it is
      //    serialized against a concurrent check-in (which contends on the same
      //    lock). Forward-compatible while custody_records does not yet exist.
      if (await this.hasOpenCustody(tx, childId)) {
        return { status: 'child_in_care' as const, childId, archivedAt: null };
      }

      // 4. Soft-delete + audit (status mutation, §M+2). Never a physical delete.
      const archivedAt = new Date();
      await tx
        .update(children)
        .set({ archivedAt, updatedAt: archivedAt })
        .where(eq(children.id, childId));

      await tx.insert(auditLog).values({
        actorUserId: motherId,
        action: 'child.archived',
        entity: 'children',
        entityId: childId,
        before: { archivedAt: null },
        after: { archivedAt: archivedAt.toISOString() },
      });

      return { status: 'archived' as const, childId, archivedAt: archivedAt.toISOString() };
    });
  }

  /**
   * AC-5 in-care check — FORWARD-COMPATIBLE with the childcare epic.
   *
   * `public.custody_records` is owned by the childcare epic (us_child_checkin_assign)
   * and DOES NOT EXIST yet (migrations through 0006 only). We guard the existence
   * with `to_regclass('public.custody_records')`: if the table is absent there can
   * be no `in_care` child, so the guard returns false and archive proceeds. The
   * moment childcare ships the table AND its cooperating `children` FOR UPDATE lock
   * (asserting archived_at IS NULL before insert), this guard becomes fully active
   * automatically — no code change here.
   *
   * The existence check is a SEPARATE statement from the EXISTS, by necessity: a
   * single SQL statement that NAMES public.custody_records fails to PARSE when the
   * relation is absent (Postgres resolves all relations at parse time, before the
   * `to_regclass` guard could short-circuit it). So we probe to_regclass first and
   * only issue the EXISTS when the table is present. Both run inside the caller's
   * transaction, under the children-row FOR UPDATE lock, so the in-care check is
   * serialized against a racing check-in (which must take the same children lock —
   * D-5 / NFR-2). custody_records is built by the childcare epic, never here.
   */
  private async hasOpenCustody(tx: Database, childId: string): Promise<boolean> {
    const regclass = await tx.execute(
      sql`SELECT to_regclass('public.custody_records') AS reg`,
    );
    const exists = (regclass as unknown as Array<{ reg: string | null }>)[0]?.reg != null;
    if (!exists) return false; // table absent ⇒ no in_care child can exist (RISK-2).

    const result = await tx.execute(sql`
      SELECT EXISTS (
        SELECT 1 FROM public.custody_records
        WHERE child_id = ${childId} AND status = 'in_care'
      ) AS in_care
    `);
    return (result as unknown as Array<{ in_care: boolean }>)[0]?.in_care === true;
  }

  /** Extract the mutable (diffable) fields from a row for audit diffing. */
  private editableFields(row: ChildRow): EditableChildFields {
    return {
      name: row.name,
      dateOfBirth: row.dateOfBirth,
      allergies: row.allergies,
      medicalNotes: row.medicalNotes,
      specialNeeds: row.specialNeeds,
      preferences: row.preferences,
      photoUrl: row.photoUrl,
    };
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
