import { createPublicKey, createVerify, type KeyObject } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import type { AppRole, Principal } from './principal.js';

interface Jwk {
  kty: string;
  alg?: string;
  kid?: string;
  crv?: string;
  use?: string;
  [k: string]: unknown;
}
interface JwtHeader {
  alg: string;
  kid?: string;
  typ?: string;
}
interface JwtClaims {
  sub?: string;
  exp?: number;
  app_metadata?: { role?: string };
  [k: string]: unknown;
}

const SUPPORTED_ALG = 'ES256'; // Supabase asymmetric signing (EC P-256)
const JWKS_TTL_MS = 10 * 60_000; // cache JWKS for 10 min (NFR-1)

function b64urlToBuf(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}
function b64urlToJson<T>(s: string): T {
  return JSON.parse(b64urlToBuf(s).toString('utf8')) as T;
}

/**
 * Verifies the Supabase JWT against the project JWKS (ES256 / EC P-256) using
 * only Node's built-in `node:crypto` — no third-party dependency.
 *
 * Rejects (throws) on: missing/malformed token, unsupported alg, unknown kid,
 * bad signature, or an `exp` in the past (EDGE-4). The role is read ONLY from
 * the signed `app_metadata.role` claim, never from the request (anti-tamper).
 */
@Injectable()
export class JwtVerifier {
  private readonly logger = new Logger(JwtVerifier.name);
  private keyCache = new Map<string, KeyObject>();
  private cacheExpiry = 0;

  constructor(
    @Optional() private readonly jwksUrl = process.env.SUPABASE_JWKS_URL,
    /** clock skew leeway, seconds */
    @Optional() private readonly leewaySec = 0,
  ) {}

  /** Verify a raw token and return the resolved {@link Principal}. Throws on any failure. */
  async verify(token: string): Promise<Principal> {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('malformed token');
    const [rawHeader, rawPayload, rawSig] = parts as [string, string, string];

    const header = b64urlToJson<JwtHeader>(rawHeader);
    if (header.alg !== SUPPORTED_ALG) throw new Error(`unsupported alg: ${header.alg}`);
    if (!header.kid) throw new Error('missing kid');

    const key = await this.resolveKey(header.kid);

    // ES256 = ECDSA P-256 over SHA-256; the JWT signature is raw R||S (64 bytes),
    // which Node's verifier accepts via dsaEncoding 'ieee-p1363'.
    const verifyOk = createVerify('SHA256')
      .update(`${rawHeader}.${rawPayload}`)
      .verify({ key, dsaEncoding: 'ieee-p1363' }, b64urlToBuf(rawSig));
    if (!verifyOk) throw new Error('bad signature');

    const claims = b64urlToJson<JwtClaims>(rawPayload);

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp + this.leewaySec < nowSec) {
      throw new Error('token expired');
    }
    if (!claims.sub) throw new Error('missing sub');

    const role = (claims.app_metadata?.role ?? null) as AppRole | null;
    if (!role) throw new Error('missing role claim');

    return {
      userId: claims.sub,
      role,
      // The mother is her own tenant root; staff have no tenant root (AC-1/AC-5).
      motherId: role === 'mother' ? claims.sub : null,
    };
  }

  private async resolveKey(kid: string): Promise<KeyObject> {
    if (Date.now() > this.cacheExpiry) this.keyCache.clear();
    const cached = this.keyCache.get(kid);
    if (cached) return cached;

    if (!this.jwksUrl) throw new Error('SUPABASE_JWKS_URL not set');
    const res = await fetch(this.jwksUrl);
    if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
    const { keys } = (await res.json()) as { keys: Jwk[] };

    this.cacheExpiry = Date.now() + JWKS_TTL_MS;
    for (const jwk of keys) {
      if (!jwk.kid) continue;
      try {
        this.keyCache.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
      } catch (e) {
        this.logger.warn(`skipping unimportable JWK kid=${jwk.kid}: ${(e as Error).message}`);
      }
    }
    const key = this.keyCache.get(kid);
    if (!key) throw new Error(`unknown kid: ${kid}`);
    return key;
  }
}
