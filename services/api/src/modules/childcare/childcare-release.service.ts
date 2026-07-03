import { createHash, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../db/client.js';
import type { Principal } from '../identity/auth/index.js';
import { ChildcareEventPublisher } from './childcare.events.js';
import type {
  CustodyReleasedEvent,
  ReleaseResponse,
  ReleaseResult,
} from './dto/release.dto.js';

/**
 * Hash a raw confirm token for at-rest storage / lookup. The raw PIN/QR value is
 * NEVER stored or logged (threat model, §M+2 redaction) — only its sha256 hex
 * digest. Lookup is by this same digest; the final match is a constant-time
 * compare (see verifyTokenBinding).
 */
export function hashReleaseToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** Timing-safe hex-digest compare (never short-circuits on content). */
function safeHashEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) {
    // still burn a comparison to avoid a length oracle.
    timingSafeEqual(ab, ab);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

interface CustodyRow {
  id: string;
  child_id: string;
  mother_id: string;
  visit_id: string;
  check_in_at: Date;
}

interface TokenRow {
  id: string;
  child_id: string;
  mother_id: string;
  code_hash: string;
  expires_at: Date;
  consumed_at: Date | null;
}

/**
 * childcare — release to the registered mother only (us_child_release).
 *
 * Release closes the custody_records row (in_care → released, stamps the
 * authoritative check_out_at §8 metering reads) and is the safety-critical pivot of
 * the §1 design fact: a child is released ONLY to the registered mother (§M+3.5).
 *
 * Authorization is a mother confirm token (PIN/QR), NOT the operator role. The
 * operator (reception_admin/nanuna) is admitted by the controller RolesGuard to
 * submit the request, but the release only authorizes when the token is:
 *   (a) valid + unexpired + unconsumed, AND
 *   (b) bound to THIS child's mother — token.child_id = custody.child_id AND
 *       token.mother_id = custody.mother_id (AC-2, §M+3.5).
 * No other path releases (AC-3); no operator override in v1 (D-4).
 *
 * One DB transaction (tech.md §Proposed Approach):
 *   1. Resolve the in_care custody row by child_id. None ⇒ neutral already_released
 *      (EDGE-3), no write.
 *   2. Verify the token (hashed lookup + binding + TTL + unconsumed). Any failure ⇒
 *      refuse: audit release_refused, row stays in_care (AC-3, EDGE-1/EDGE-4).
 *   3. Guarded transition: UPDATE ... WHERE id=$1 AND status='in_care'. rowCount=0
 *      (a concurrent release won) ⇒ no-op already_released (EDGE-2).
 *   4. Consume the token (single-use, guarded WHERE consumed_at IS NULL).
 *   5. Audit childcare.custody.released (who/child/when — §M+2), in-transaction.
 * Then, after commit, emit childcare.custody.released → metering (AC-4, OOS-2).
 *
 * mother_id is resolved server-side from the custody row (§3) — never client input.
 */
@Injectable()
export class ChildcareReleaseService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly events: ChildcareEventPublisher,
  ) {}

  /** AC-1..AC-5, EDGE-1..EDGE-4. Release one child to the registered mother. */
  async release(
    childId: string,
    confirmToken: string,
    operator: Principal,
  ): Promise<ReleaseResponse> {
    const presentedHash = hashReleaseToken(confirmToken);

    const { result, event } = await this.db.transaction(async (tx) => {
      // 1. Resolve the child's OPEN (in_care) custody record (tech.md step 1 — no
      //    row lock; the guarded UPDATE below is the race guard, EDGE-2/D-2, so we
      //    do NOT hold FOR UPDATE across the whole transaction — that would
      //    serialize every concurrent request behind the winner and starve a small
      //    connection pool). No in_care row ⇒ neutral already_released (EDGE-3), no
      //    write.
      const custodyRows = (await tx.execute(sql`
        SELECT id, child_id, mother_id, visit_id, check_in_at
        FROM public.custody_records
        WHERE child_id = ${childId} AND status = 'in_care'
      `)) as unknown as CustodyRow[];
      const custody = custodyRows[0];
      if (!custody) {
        return { result: { status: 'already_released' as const, childId }, event: null };
      }

      // 2. Verify the mother confirm token (AC-2 / §M+3.5). The token authorizes
      //    ONLY when it is bound to THIS custody's (child_id, mother_id), unexpired,
      //    and unconsumed. Any failure ⇒ neutral refusal, audited, row stays in_care.
      const tokenOk = await this.verifyTokenBinding(tx, presentedHash, custody);
      if (!tokenOk.ok) {
        // §M+2 — audit the refusal as a safety event (D-5). NEUTRAL: no raw code,
        // no mother identity, no which-check-failed reason. child_id + who tried.
        await this.audit(
          tx,
          operator.userId,
          'childcare.custody.release_refused',
          custody.id,
          null,
          { childId, outcome: 'refused' },
        );
        return { result: { status: 'refused' as const }, event: null };
      }

      // 3. Guarded idempotent transition (EDGE-2, §M+3.3). WHERE status='in_care'
      //    means exactly one concurrent request flips the row; a loser gets
      //    rowCount=0 ⇒ no-op already_released (no second check_out_at, no dup
      //    audit/metering).
      const updated = (await tx.execute(sql`
        UPDATE public.custody_records
        SET status = 'released', check_out_at = now(), updated_at = now()
        WHERE id = ${custody.id} AND status = 'in_care'
        RETURNING check_out_at
      `)) as unknown as Array<{ check_out_at: Date }>;
      if (updated.length === 0) {
        return { result: { status: 'already_released' as const, childId }, event: null };
      }
      const checkOutAt = new Date(updated[0]!.check_out_at).toISOString();

      // 4. Consume the token (single-use, EDGE-4). Guarded WHERE consumed_at IS NULL
      //    so a token can only ever be consumed once.
      await tx.execute(sql`
        UPDATE public.custody_release_tokens
        SET consumed_at = now()
        WHERE id = ${tokenOk.tokenId} AND consumed_at IS NULL
      `);

      // 5. §M+2 audit — safety-critical status change (who confirmed / which child /
      //    when), IN the same transaction as the flip so an audit failure rolls back
      //    the release (no unaudited release). Raw PIN is NEVER in the payload.
      await this.audit(
        tx,
        operator.userId,
        'childcare.custody.released',
        custody.id,
        { status: 'in_care' },
        { status: 'released', childId, checkOutAt },
      );

      const event: CustodyReleasedEvent = {
        type: 'childcare.custody.released',
        custodyId: custody.id,
        childId,
        motherId: custody.mother_id,
        visitId: custody.visit_id,
        checkInAt: new Date(custody.check_in_at).toISOString(),
        checkOutAt,
        releasedBy: operator.userId,
      };
      return {
        result: {
          status: 'released' as const,
          custodyId: custody.id,
          childId,
          checkOutAt,
        },
        event,
      };
    });

    // Emit AFTER commit, exactly once per genuine release (AC-4). The guarded UPDATE
    // guarantees a concurrent loser never produces an event ⇒ no double metering
    // (EDGE-2). The publisher never throws — a publish failure must not undo the
    // committed release.
    if (event) this.events.publishReleased(event);

    return { result };
  }

  /**
   * Verify the presented token authorizes releasing THIS custody record (§M+3.5).
   * Looks up candidate tokens by hash (indexed), then requires an EXACT constant-time
   * hash match AND token.child_id = custody.child_id AND token.mother_id =
   * custody.mother_id AND expires_at > now() AND consumed_at IS NULL. Returns the
   * matching token id on success. All failure modes collapse to a single neutral
   * `{ ok: false }` (no disclosure of which condition failed — EDGE-1, D-5).
   */
  private async verifyTokenBinding(
    tx: Database,
    presentedHash: string,
    custody: CustodyRow,
  ): Promise<{ ok: true; tokenId: string } | { ok: false }> {
    // No FOR UPDATE: single-use is enforced by the guarded consume UPDATE
    // (WHERE consumed_at IS NULL), not by holding a row lock here — keeping the
    // transaction short so a small connection pool never starves under concurrency.
    const rows = (await tx.execute(sql`
      SELECT id, child_id, mother_id, code_hash, expires_at, consumed_at
      FROM public.custody_release_tokens
      WHERE code_hash = ${presentedHash}
    `)) as unknown as TokenRow[];

    const now = Date.now();
    for (const t of rows) {
      const bound =
        safeHashEqual(t.code_hash, presentedHash) &&
        t.child_id === custody.child_id &&
        t.mother_id === custody.mother_id;
      const live = t.consumed_at === null && new Date(t.expires_at).getTime() > now;
      if (bound && live) return { ok: true, tokenId: t.id };
    }
    return { ok: false };
  }

  /**
   * Write one audit_log row (§M+2). Matches the project audit shape
   * (actor_user_id, action, entity, entity_id, before, after). before/after carry
   * only redacted status/context — NEVER the raw confirm token (redaction).
   */
  private async audit(
    tx: Database,
    actorUserId: string,
    action: string,
    custodyId: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
  ): Promise<void> {
    const beforeJson = before === null ? null : JSON.stringify(before);
    const afterJson = JSON.stringify(after);
    await tx.execute(sql`
      INSERT INTO public.audit_log
        (actor_user_id, action, entity, entity_id, before, after)
      VALUES
        (${actorUserId}, ${action}, 'custody_records', ${custodyId},
         ${beforeJson}::jsonb, ${afterJson}::jsonb)
    `);
  }
}
