import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, type Database } from '../../../db/client.js';
import { auditLog } from '../../../db/schema/audit-log.js';

export type DenialReason = 'role' | 'tenant_scope' | 'not_assigned' | 'unauthenticated';

export interface AccessDeniedInput {
  /** null when the request was unauthenticated (EDGE-4) */
  actorUserId: string | null;
  /** resource TYPE only, e.g. 'children' — never an owner id or row data (redaction) */
  entity: string;
  reason: DenialReason;
}

/**
 * Writes the AUDIT_LOG `access.denied` permission/security event (AC-6).
 * Uses the service-role DB client (bypasses RLS — audit_log is service-role only).
 *
 * Redaction: the row carries the actor, the resource TYPE, and the reason only —
 * never the foreign owner id, the requested resource id, or any row data.
 */
@Injectable()
export class AccessDeniedAuditService {
  private readonly logger = new Logger(AccessDeniedAuditService.name);

  constructor(@Inject(DB) private readonly db: Database) {}

  async recordDenied(input: AccessDeniedInput): Promise<void> {
    try {
      await this.db.insert(auditLog).values({
        actorUserId: input.actorUserId,
        action: 'access.denied',
        entity: input.entity,
        before: null,
        after: { reason: input.reason },
      });
    } catch (e) {
      // Auditing must never crash the denial response; log and move on.
      this.logger.error(`failed to write access.denied audit: ${(e as Error).message}`);
    }
  }
}
