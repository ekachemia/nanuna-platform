import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import { ForbiddenAuthzException, type Principal } from '../identity/auth/index.js';
import type {
  ActivityEntry,
  ActivityListResponse,
  ChildCareCard,
  DashboardChild,
  DashboardResponse,
  LogActivityRequest,
} from './dto/dashboard.dto.js';

/**
 * childcare — the caregiver dashboard READ surface (us_nanuna_dashboard).
 *
 * Every read/write here is STRICTLY assignment-scoped (§3/§7, D-1): the caregiver
 * id is `principal.userId` (= auth.uid() from the JWT, resolved by JwtAuthGuard),
 * NEVER a path/body/query param. The dashboard list, the direct child-fetch, and
 * the activity write all apply the SAME scoped predicate —
 *   `custody_records.nanuna_id = <session id> AND status = 'in_care'`
 * — so a path/body id can only FILTER within her already-scoped set, never widen
 * it (IDOR-proof, AC-3 / EDGE-3, the headline check). RLS on custody_records /
 * custody_activity is the data-layer backstop (D-3 / RISK-2) if this app scope is
 * ever forgotten.
 *
 * Sensitive child health data (allergies/medical_notes/special_needs/preferences/
 * photo_url, §4) is returned ONLY for a child CURRENTLY in her care (AC-2); access
 * ends the moment the assignment ends (EDGE-2), because the scope keys on the
 * CURRENT in_care row. No billing/visit/money field is ever read or exposed here
 * (AC-5) — structurally (no such query) and by RLS.
 */
@Injectable()
export class DashboardService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * AC-1 / EDGE-1 / EDGE-4. The authenticated Nanuna's currently-assigned in_care
   * children, joined to public.children for name/age/photo + safety badges. Scope
   * is her session id; empty ⇒ [] (empty state), never a fallback to others.
   *
   * The list model exposes only safety BADGES (booleans), not the sensitive
   * free-text — that is care-card-only, minimizing sensitive data on the wide list
   * view (§4, need-to-know).
   */
  async dashboard(principal: Principal): Promise<DashboardResponse> {
    const nanunaId = this.nanunaScope(principal);
    const rows = (await this.db.execute(sql`
      SELECT
        cr.child_id                                        AS child_id,
        cr.id                                              AS custody_id,
        c.name                                             AS name,
        date_part('year', age(c.date_of_birth))::int       AS age_years,
        c.photo_url                                        AS photo_url,
        cr.check_in_at                                     AS in_care_since,
        (c.allergies      IS NOT NULL)                     AS has_allergies,
        (c.medical_notes  IS NOT NULL)                     AS has_medical,
        (c.special_needs  IS NOT NULL)                     AS has_special_needs
      FROM public.custody_records cr
      JOIN public.children c ON c.id = cr.child_id
      WHERE cr.nanuna_id = ${nanunaId}
        AND cr.status = 'in_care'
      ORDER BY cr.check_in_at ASC
    `)) as unknown as Array<{
      child_id: string;
      custody_id: string;
      name: string;
      age_years: number;
      photo_url: string | null;
      in_care_since: Date;
      has_allergies: boolean;
      has_medical: boolean;
      has_special_needs: boolean;
    }>;

    const children: DashboardChild[] = rows.map((r) => ({
      childId: r.child_id,
      custodyId: r.custody_id,
      name: r.name,
      ageYears: r.age_years,
      photoUrl: r.photo_url,
      inCareSince: new Date(r.in_care_since).toISOString(),
      safetyFlags: {
        hasAllergies: r.has_allergies,
        hasMedical: r.has_medical,
        hasSpecialNeeds: r.has_special_needs,
      },
    }));
    return { children };
  }

  /**
   * AC-2 / AC-3 / EDGE-2 / EDGE-3. The care card for ONE of her held children,
   * with the sensitive health data. The `childId` from the path is applied WITHIN
   * the scoped predicate: the child is returned only if it has a current in_care
   * row assigned to this Nanuna. A guessed/foreign/released/unknown id resolves to
   * nothing ⇒ 403 with no data (never a leak, never an enumeration oracle).
   */
  async careCard(principal: Principal, childId: string): Promise<ChildCareCard> {
    const nanunaId = this.nanunaScope(principal);
    const rows = (await this.db.execute(sql`
      SELECT
        c.id                                          AS child_id,
        c.name                                        AS name,
        date_part('year', age(c.date_of_birth))::int  AS age_years,
        c.photo_url                                   AS photo_url,
        c.allergies                                   AS allergies,
        c.medical_notes                               AS medical_notes,
        c.special_needs                               AS special_needs,
        c.preferences                                 AS preferences,
        cr.check_in_at                                AS in_care_since
      FROM public.custody_records cr
      JOIN public.children c ON c.id = cr.child_id
      WHERE cr.child_id = ${childId}
        AND cr.nanuna_id = ${nanunaId}
        AND cr.status = 'in_care'
      LIMIT 1
    `)) as unknown as Array<{
      child_id: string;
      name: string;
      age_years: number;
      photo_url: string | null;
      allergies: string | null;
      medical_notes: string | null;
      special_needs: string | null;
      preferences: string | null;
      in_care_since: Date;
    }>;
    const row = rows[0];
    // Not her current in_care child (foreign / released / unknown) ⇒ 403, no data.
    if (!row) throw new ForbiddenAuthzException();

    return {
      childId: row.child_id,
      name: row.name,
      ageYears: row.age_years,
      photoUrl: row.photo_url,
      allergies: row.allergies,
      medicalNotes: row.medical_notes,
      specialNeeds: row.special_needs,
      preferences: row.preferences,
      inCareSince: new Date(row.in_care_since).toISOString(),
    };
  }

  /**
   * AC-4. Log a care note for one of her CURRENT in_care children. Steps:
   *  1. Resolve the child's current in_care custody row assigned to THIS Nanuna
   *     (the same scoped predicate). None ⇒ 403 (foreign/released/unknown), no row.
   *  2. INSERT the custody_activity row {child_id, custody_id, nanuna_id, note}.
   *  3. Write the childcare.activity_logged AUDIT_LOG row (§M+2) IN the same
   *     transaction, so an audit failure rolls back the entry (no unaudited note).
   *     The audit `after` carries only NON-sensitive identifiers (ids + a note
   *     flag) — the sensitive child health data is never copied into the trail.
   */
  async logActivity(principal: Principal, req: LogActivityRequest): Promise<ActivityEntry> {
    const nanunaId = this.nanunaScope(principal);
    return this.db.transaction(async (tx) => {
      // 1. Same scoped predicate — resolve her CURRENT in_care assignment for this
      //    child. FOR NO KEY UPDATE holds the assignment stable so a concurrent
      //    release cannot slip the row out from under the audited insert.
      const custodyRows = (await tx.execute(sql`
        SELECT id
        FROM public.custody_records
        WHERE child_id = ${req.childId}
          AND nanuna_id = ${nanunaId}
          AND status = 'in_care'
        LIMIT 1
        FOR NO KEY UPDATE
      `)) as unknown as Array<{ id: string }>;
      const custody = custodyRows[0];
      if (!custody) throw new ForbiddenAuthzException(); // not her held child ⇒ 403, no row.

      // 2. Insert the care note against HER id + a server timestamp.
      const inserted = (await tx.execute(sql`
        INSERT INTO public.custody_activity (child_id, custody_id, nanuna_id, note)
        VALUES (${req.childId}, ${custody.id}, ${nanunaId}, ${req.note})
        RETURNING id, child_id, nanuna_id, note, created_at
      `)) as unknown as Array<{
        id: string;
        child_id: string;
        nanuna_id: string;
        note: string;
        created_at: Date;
      }>;
      const row = inserted[0]!;

      // 3. §M+2 audit — a care event against her id. NO sensitive child health data
      //    in the trail (only ids + a note-present flag). Same transaction.
      const auditAfter = JSON.stringify({
        childId: row.child_id,
        custodyId: custody.id,
        nanunaId,
        note: '[redacted]',
        notePresent: true,
      });
      await tx.execute(sql`
        INSERT INTO public.audit_log
          (actor_user_id, action, entity, entity_id, before, after)
        VALUES
          (${nanunaId}, 'childcare.activity_logged', 'custody_activity',
           ${row.id}, NULL, ${auditAfter}::jsonb)
      `);

      return {
        id: row.id,
        childId: row.child_id,
        nanunaId: row.nanuna_id,
        note: row.note,
        createdAt: new Date(row.created_at).toISOString(),
      };
    });
  }

  /**
   * AC-4 (recent-entries list). Her recent activity for a child she CURRENTLY
   * holds in_care (same scoped predicate). A child not in her care ⇒ [] — no leak
   * of another caregiver's feed. Newest first.
   */
  async activityFeed(principal: Principal, childId: string): Promise<ActivityListResponse> {
    const nanunaId = this.nanunaScope(principal);
    const rows = (await this.db.execute(sql`
      SELECT a.id, a.child_id, a.nanuna_id, a.note, a.created_at
      FROM public.custody_activity a
      WHERE a.child_id = ${childId}
        AND a.nanuna_id = ${nanunaId}
        AND EXISTS (
          SELECT 1 FROM public.custody_records cr
          WHERE cr.child_id = a.child_id
            AND cr.nanuna_id = ${nanunaId}
            AND cr.status = 'in_care'
        )
      ORDER BY a.created_at DESC
      LIMIT 50
    `)) as unknown as Array<{
      id: string;
      child_id: string;
      nanuna_id: string;
      note: string;
      created_at: Date;
    }>;
    const entries: ActivityEntry[] = rows.map((r) => ({
      id: r.id,
      childId: r.child_id,
      nanunaId: r.nanuna_id,
      note: r.note,
      createdAt: new Date(r.created_at).toISOString(),
    }));
    return { entries };
  }

  /**
   * The session-derived caregiver scope (§3). The id ALWAYS comes from the JWT
   * principal — never client input. The controller RolesGuard is the primary role
   * boundary (nanuna-only); this service-layer check is the backstop: a non-nanuna
   * principal has no care scope, so its id can never match a nanuna_id and all
   * reads/writes resolve to nothing (empty list / 403), never a leak.
   */
  private nanunaScope(principal: Principal): string {
    if (principal.role !== 'nanuna') throw new ForbiddenAuthzException();
    return principal.userId;
  }
}
