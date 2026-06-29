import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { auditLog } from '../../db/schema/audit-log.js';
import { children, type ChildRow } from '../../db/schema/children.js';
import { users } from '../../db/schema/users.js';
import type { Principal } from '../identity/auth/index.js';
import { TenantScopeService } from '../identity/auth/index.js';
import {
  type ArchiveChildResponse,
  type ChildResponse,
  type CreateChildOnBehalfRequest,
  type CreateChildRequest,
  type EditableChildFields,
  type ListChildrenResponse,
  type UpdateChildRequest,
  diffChildForAudit,
  isPlausibleDob,
  redactChildForAudit,
} from './dto/child.dto.js';

/** Roles authorized to manage a child cross-mother at the desk (AC-4, EDGE-5, §3). */
const OPERATOR_ROLES = new Set(['reception_admin', 'admin']);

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

  // ==========================================================================
  // us_reception_manage_child — operator (desk) variant.
  //
  // A reception_admin/admin manages a child ON A SPECIFIC MOTHER'S BEHALF (§3
  // operator privilege, D-3). Field rules, validation, redaction, soft-delete,
  // and the in-care archive guard are IDENTICAL to self-service (AC-3, AC-5) —
  // only TWO things differ:
  //   (1) AUTHORIZATION — the operator acts cross-mother, so the §3 RLS own-row
  //       scope cannot apply; the controller's RolesGuard ({reception_admin,
  //       admin}) is the authorization boundary, backed here by an operator-role
  //       re-check (defence in depth). A mother/nanuna is rejected with NO read
  //       or write (AC-4, EDGE-5).
  //   (2) ATTRIBUTION — the AUDIT_LOG actor is the AUTHENTICATED OPERATOR
  //       (principal.userId, from the session), NEVER the mother and NEVER a
  //       client-supplied id (D-1, EDGE-4, §M+2). The redacted audit snapshot
  //       still carries the TARGET mother's id (motherId in redactChildForAudit /
  //       the diff), so the trail records BOTH who acted and on whose child.
  // ==========================================================================

  /**
   * AC-1 + EDGE-1/EDGE-2/EDGE-4. Create a child on the CONFIRMED target mother's
   * behalf. mother_id is the explicit, validated target — NEVER the operator's id
   * (AC-1). The target is validated to be a real USERS.role = 'mother' account
   * first; a missing/non-mother target ⇒ mother_not_found (EDGE-2, OOS-3), no row.
   * The child.created audit actor is the operator (D-1, §M+2); sensitive fields
   * redacted. Insert + audit are ONE transaction.
   */
  async createChildOnBehalf(
    input: CreateChildOnBehalfRequest,
    operator: Principal,
  ): Promise<ChildResponse> {
    this.assertOperator(operator);
    const motherId = input.motherId;

    // EDGE-2: the target must be a real, existing mother account. This story
    // does NOT create accounts (OOS-3) — a missing/non-mother target is refused
    // with no children row written.
    await this.assertTargetMother(motherId);

    // A supplied photo path MUST live under the TARGET mother's prefix (the
    // child belongs to her, not the operator) — same Storage-RLS guard as
    // self-service, but keyed to the target.
    if (input.photoUrl !== undefined) {
      this.assertOwnPhotoPath(input.photoUrl, motherId);
    }

    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(children)
        .values({
          motherId, // the CONFIRMED target mother, never the operator (AC-1)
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

      // §M+2 audit — actor = the OPERATOR (D-1, EDGE-4), sensitive redacted. The
      // snapshot's motherId records the target mother (who the child belongs to).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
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
   * AC-2 + EDGE-3/EDGE-4. Edit a child on a mother's behalf. The child's
   * mother_id is read SERVER-SIDE from the row (the operator does not re-supply
   * ownership on edit, tech.md §Typed Contract). Same validation + redaction as
   * self-service; the child.updated audit actor is the OPERATOR (D-1, §M+2).
   * The photo path, if supplied, must live under the child's OWNING mother's
   * prefix. A missing child ⇒ 404 (no disclosure). Concurrent mother+operator
   * edits are last-write-wins, each audited with its distinct actor (EDGE-3, D-5).
   */
  async updateChildAsOperator(
    childId: string,
    input: UpdateChildRequest,
    operator: Principal,
  ): Promise<ChildResponse> {
    this.assertOperator(operator);

    const updated = await this.db.transaction(async (tx) => {
      // Lock + read the child cross-mother (operator path). FOR UPDATE keeps a
      // concurrent archive from racing the edit on the same row.
      const [row] = await tx
        .select()
        .from(children)
        .where(eq(children.id, childId))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      // Photo path is keyed to the OWNING mother (read from the row), not the
      // operator. null = clear, no path to check.
      if (input.photoUrl != null) {
        this.assertOwnPhotoPath(input.photoUrl, row.motherId);
      }

      const before: EditableChildFields = this.editableFields(row);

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

      // Re-validate the MERGED result under the create rules (AC-3 parity).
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

      // True no-op: nothing changed ⇒ no row write, no audit.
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

      // §M+2 audit — actor = the OPERATOR (D-1, EDGE-4); before/after limited to
      // changed fields, sensitive values redacted (AC-2/AC-3).
      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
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
   * AC-5. Archive a child on a mother's behalf. Reuses the CORRECTED archive
   * guard verbatim (D-6 / us_edit_child_profile D-5): in ONE transaction,
   * SELECT ... FOR UPDATE on the children row → idempotent re-archive →
   * in-care guard under the lock → set archived_at + child.archived audit
   * (actor = the OPERATOR, §M+2). The children FOR UPDATE is the serialization
   * point shared with the §7 check-in path so a child is never both archived and
   * in_care (the desk is the likeliest race site). A missing child ⇒ 404.
   */
  async archiveChildAsOperator(
    childId: string,
    operator: Principal,
  ): Promise<ArchiveChildResponse> {
    this.assertOperator(operator);

    return this.db.transaction(async (tx) => {
      // 1. Lock the children row cross-mother (operator path). Half of the
      //    cooperating lock that serializes archive ∥ check-in (D-6).
      const [row] = await tx
        .select({ id: children.id, archivedAt: children.archivedAt })
        .from(children)
        .where(eq(children.id, childId))
        .for('update');

      if (!row) throw new NotFoundException({ status: 'not_found' });

      // 2. Idempotent re-archive: no second write, no duplicate audit.
      if (row.archivedAt) {
        return {
          status: 'already_archived' as const,
          childId,
          archivedAt: row.archivedAt.toISOString(),
        };
      }

      // 3. In-care guard (AC-5), under the children-row lock so it serializes
      //    against a concurrent check-in.
      if (await this.hasOpenCustody(tx, childId)) {
        return { status: 'child_in_care' as const, childId, archivedAt: null };
      }

      // 4. Soft-delete + audit (status mutation, §M+2; actor = the OPERATOR).
      const archivedAt = new Date();
      await tx
        .update(children)
        .set({ archivedAt, updatedAt: archivedAt })
        .where(eq(children.id, childId));

      await tx.insert(auditLog).values({
        actorUserId: operator.userId,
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
   * AC-4 / EDGE-5 defence-in-depth. The RolesGuard is the primary gate, but the
   * service re-checks the principal is an operator role so a misuse of these
   * methods (or a guard regression) still fails closed — no cross-mother read or
   * write occurs for a mother/nanuna.
   */
  private assertOperator(principal: Principal): void {
    if (!OPERATOR_ROLES.has(principal.role)) {
      throw new ForbiddenException({ status: 'forbidden' });
    }
  }

  /**
   * EDGE-1/EDGE-2 mis-attribution guard. The confirmed target must resolve to a
   * real USERS row with role = 'mother'; a missing account or a non-mother role
   * ⇒ 409 mother_not_found (the account must be created via identity first —
   * OOS-3). Reading public.users is the only cross-service touch (read-only).
   */
  private async assertTargetMother(motherId: string): Promise<void> {
    const [row] = await this.db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, motherId));
    if (!row || row.role !== 'mother') {
      throw new ConflictException({ status: 'mother_not_found' });
    }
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
