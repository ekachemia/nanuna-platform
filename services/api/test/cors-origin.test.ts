import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_ORIGINS,
  DEFAULT_PREVIEW_SUFFIX,
  isAllowedOrigin,
  parseAllowedOrigins,
} from '../src/cors-origin.js';

/**
 * CORS origin policy. The rule this replaces allowed ANY `*.vercel.app` origin,
 * i.e. every Vercel deployment on the internet. These tests pin the boundary so
 * it cannot widen again by accident.
 */

const ALLOWED = DEFAULT_ALLOWED_ORIGINS;

describe('parseAllowedOrigins', () => {
  it('falls back to the production + local defaults', () => {
    expect(parseAllowedOrigins(undefined)).toEqual(ALLOWED);
  });

  it('splits and trims a comma-separated override', () => {
    expect(parseAllowedOrigins(' https://a.ge , https://b.ge ')).toEqual([
      'https://a.ge',
      'https://b.ge',
    ]);
  });

  it('drops empty entries from a trailing comma', () => {
    expect(parseAllowedOrigins('https://a.ge,,')).toEqual(['https://a.ge']);
  });
});

describe('isAllowedOrigin', () => {
  it('allows the production site and local dev', () => {
    expect(isAllowedOrigin('https://nanuna.ge', ALLOWED)).toBe(true);
    expect(isAllowedOrigin('https://www.nanuna.ge', ALLOWED)).toBe(true);
    expect(isAllowedOrigin('http://localhost:3000', ALLOWED)).toBe(true);
  });

  it('allows this project\'s own Vercel preview deployments', () => {
    expect(
      isAllowedOrigin(
        `https://nanuna-platform-web-git-featu-db12c2${DEFAULT_PREVIEW_SUFFIX}`,
        ALLOWED,
      ),
    ).toBe(true);
  });

  it('REJECTS someone else\'s vercel.app deployment', () => {
    expect(isAllowedOrigin('https://evil.vercel.app', ALLOWED)).toBe(false);
    expect(isAllowedOrigin('https://totally-unrelated.vercel.app', ALLOWED)).toBe(false);
  });

  it('REJECTS a project that merely copies our name prefix', () => {
    // Anyone can create a Vercel project called "nanuna-platform-web-evil";
    // only the team suffix is actually issued to us.
    expect(isAllowedOrigin('https://nanuna-platform-web-evil.vercel.app', ALLOWED)).toBe(
      false,
    );
  });

  it('REJECTS a lookalike domain that merely ends with our suffix', () => {
    expect(
      isAllowedOrigin(
        `https://nanuna-platform-web.attacker.com${DEFAULT_PREVIEW_SUFFIX}`,
        ALLOWED,
      ),
    ).toBe(false);
  });

  it('REJECTS plain http for a preview host', () => {
    expect(
      isAllowedOrigin(`http://nanuna-platform-web-abc${DEFAULT_PREVIEW_SUFFIX}`, ALLOWED),
    ).toBe(false);
  });

  it('allows a request with no Origin header (curl, health checks, server-to-server)', () => {
    // CORS does not apply to non-browser callers; the auth guards stop those.
    expect(isAllowedOrigin(undefined, ALLOWED)).toBe(true);
  });

  it('honours a renamed team via the suffix override', () => {
    const suffix = '-new-team-projects.vercel.app';
    expect(isAllowedOrigin(`https://nanuna-platform-web-x${suffix}`, ALLOWED, suffix)).toBe(
      true,
    );
    // ...and the old suffix stops working once overridden.
    expect(
      isAllowedOrigin(
        `https://nanuna-platform-web-x${DEFAULT_PREVIEW_SUFFIX}`,
        ALLOWED,
        suffix,
      ),
    ).toBe(false);
  });
});
