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

/**
 * SEC-1 lockout tuning (mirrors identity login: LOCK_THRESHOLD=5, 15-min window).
 * The mother confirm token is a short desk PIN (min length 4), brute-forceable per
 * child within/across TTL windows; the threat model mandates a per-child/operator
 * rate-limit + lockout (tech.md §Threat Model "Controls required", RISK-2).
 */
const LOCK_THRESHOLD = 5;
const LOCK_WINDOW_SECONDS = 15 * 60;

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

      // 1b. SEC-1 lockout PRE-CHECK (before any token verification). If this
      //     (child, operator) pair is inside an active lockout window, refuse
      //     immediately — a CORRECT token during the window is STILL refused and the
      //     lock is NOT extended (mirrors identity login EDGE-3). The refusal is the
      //     SAME neutral shape as any other (byte-identical { status: 'refused' }),
      //     so the lock discloses nothing distinguishing. The locked attempt is
      //     audited as an ordinary release_refused safety event (no new signal).
      const locked = await this.isLocked(tx, custody.child_id, operator.userId);
      if (locked) {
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

      // 2. Verify the mother confirm token (AC-2 / §M+3.5). The token authorizes
      //    ONLY when it is bound to THIS custody's (child_id, mother_id), unexpired,
      //    and unconsumed. Any failure ⇒ neutral refusal, audited, row stays in_care.
      const tokenOk = await this.verifyTokenBinding(tx, presentedHash, custody);
      if (!tokenOk.ok) {
        // SEC-1: record the failed attempt and (at the threshold) engage the lock —
        // brute-force defense against a short PIN. Atomic UPSERT increment so the
        // lock engages at EXACTLY the threshold even under concurrent failures; the
        // single into-lock transition is audited once as release_locked.
        const causedLock = await this.recordFailure(tx, custody.child_id, operator.userId);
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
        if (causedLock) {
          // The moment the counter reaches the threshold, audit the lock ONCE
          // (§M+2 security event). NEUTRAL payload — no raw code, no mother identity.
          await this.audit(
            tx,
            operator.userId,
            'childcare.custody.release_locked',
            custody.id,
            null,
            { childId, lockedForSeconds: LOCK_WINDOW_SECONDS, threshold: LOCK_THRESHOLD },
          );
        }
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

      // 4b. SEC-1: a successful release RESETS the failed-attempt counter + clears
      //     any lock for this (child, operator) pair — a legitimate pickup starts a
      //     fresh streak (mirrors identity login success reset).
      await this.resetFailures(tx, custody.child_id, operator.userId);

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
   * SEC-1 lockout pre-check. Returns true when this (child, operator) pair is
   * inside an active lockout window (locked_until > now()). Read under a row lock so
   * a concurrent recordFailure that engages the lock is serialized correctly. A row
   * that does not yet exist is never locked. The lock is NOT extended here (reading
   * only) — mirrors identity login's pre-check (EDGE-3).
   */
  private async isLocked(
    tx: Database,
    childId: string,
    operatorId: string,
  ): Promise<boolean> {
    const rows = (await tx.execute(sql`
      SELECT locked_until
      FROM public.release_attempts
      WHERE child_id = ${childId} AND operator_id = ${operatorId}
      FOR UPDATE
    `)) as unknown as Array<{ locked_until: Date | null }>;
    const lockedUntil = rows[0]?.locked_until ?? null;
    return lockedUntil !== null && new Date(lockedUntil).getTime() > Date.now();
  }

  /**
   * SEC-1: record one failed release attempt for (child, operator) and, at the
   * threshold, engage the lockout. Atomic single-statement UPSERT so N concurrent
   * failures land the count at exactly N with the lock set once (mirrors identity
   * login EDGE-5): the CASE engages the lock the moment existing count + 1 reaches
   * the threshold and only while not already locked. Returns caused_lock = the
   * single into-lock TRANSITION so release_locked is audited exactly once.
   */
  private async recordFailure(
    tx: Database,
    childId: string,
    operatorId: string,
  ): Promise<boolean> {
    const rows = (await tx.execute(sql`
      INSERT INTO public.release_attempts
        (child_id, operator_id, failed_count, last_failed_at, locked_until, updated_at)
      VALUES (${childId}, ${operatorId}, 1, now(), NULL, now())
      ON CONFLICT (child_id, operator_id) DO UPDATE
         SET failed_count = release_attempts.failed_count + 1,
             last_failed_at = now(),
             locked_until = CASE
               WHEN release_attempts.locked_until IS NOT NULL AND release_attempts.locked_until > now()
                 THEN release_attempts.locked_until
               WHEN release_attempts.failed_count + 1 >= ${LOCK_THRESHOLD}
                 THEN now() + (${LOCK_WINDOW_SECONDS} * interval '1 second')
               ELSE NULL
             END,
             updated_at = now()
      RETURNING failed_count AS new_count,
                (failed_count = ${LOCK_THRESHOLD}) AS caused_lock
    `)) as unknown as Array<{ new_count: number; caused_lock: boolean }>;
    return rows[0]?.caused_lock === true;
  }

  /**
   * SEC-1: reset the failed-attempt counter + clear any lock on a successful release
   * (legitimate pickup ⇒ fresh streak). Idempotent no-op when no row exists.
   */
  private async resetFailures(
    tx: Database,
    childId: string,
    operatorId: string,
  ): Promise<void> {
    await tx.execute(sql`
      UPDATE public.release_attempts
      SET failed_count = 0, locked_until = NULL, updated_at = now()
      WHERE child_id = ${childId} AND operator_id = ${operatorId}
    `);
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
