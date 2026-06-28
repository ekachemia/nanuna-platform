import { describe, expect, it } from 'vitest';
import {
  CreateChildRequest,
  FREE_TEXT_MAX,
  NAME_MAX,
  isPlausibleDob,
  redactChildForAudit,
} from '../../src/modules/profiles/dto/child.dto.js';

// ---------------------------------------------------------------------------
// us_create_child_profile [layer=be] — DTO contract (no DB, no network).
// Pure validation + redaction logic: DOB plausibility (EDGE-1), free-text caps
// (EDGE-4), required name (AC-4), and the §M+2 audit redaction (AC-2/EDGE-5).
// ---------------------------------------------------------------------------

const isoOffsetYears = (years: number, days = 0): string => {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() + days),
  );
  return d.toISOString().slice(0, 10);
};

describe('isPlausibleDob (EDGE-1)', () => {
  const now = new Date('2026-06-28T00:00:00.000Z');

  it('ac4_today passes (boundary)', () => {
    expect(isPlausibleDob('2026-06-28', now)).toBe(true);
  });

  it('ac4_tomorrow is rejected (not in the future)', () => {
    expect(isPlausibleDob('2026-06-29', now)).toBe(false);
  });

  it('ac4_exactly 18y ago passes (lower boundary)', () => {
    expect(isPlausibleDob('2008-06-28', now)).toBe(true);
  });

  it('ac4_one day past 18y is rejected (implausibly old)', () => {
    expect(isPlausibleDob('2008-06-27', now)).toBe(false);
  });
});

describe('CreateChildRequest (AC-4, EDGE-4)', () => {
  it('ac1_accepts the minimal required body (name + dateOfBirth)', () => {
    const r = CreateChildRequest.safeParse({ name: 'Mariam', dateOfBirth: isoOffsetYears(3) });
    expect(r.success).toBe(true);
  });

  it('ac4_rejects a blank/whitespace-only name with a name field error', () => {
    const r = CreateChildRequest.safeParse({ name: '   ', dateOfBirth: isoOffsetYears(2) });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.path[0] === 'name')).toBe(true);
  });

  it('ac4_rejects a future dateOfBirth keyed to dateOfBirth', () => {
    const r = CreateChildRequest.safeParse({ name: 'Nino', dateOfBirth: isoOffsetYears(0, 5) });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.path[0] === 'dateOfBirth')).toBe(true);
  });

  it('edge4_free-text at exactly 2000 chars passes; 2001 is rejected (not truncated)', () => {
    const base = { name: 'Ana', dateOfBirth: isoOffsetYears(1) };
    expect(CreateChildRequest.safeParse({ ...base, allergies: 'a'.repeat(FREE_TEXT_MAX) }).success).toBe(true);
    const over = CreateChildRequest.safeParse({ ...base, medicalNotes: 'm'.repeat(FREE_TEXT_MAX + 1) });
    expect(over.success).toBe(false);
  });

  it('ac4_rejects a name over the 200-char cap', () => {
    const r = CreateChildRequest.safeParse({ name: 'x'.repeat(NAME_MAX + 1), dateOfBirth: isoOffsetYears(1) });
    expect(r.success).toBe(false);
  });
});

describe('redactChildForAudit (AC-2, EDGE-5, §M+2)', () => {
  it('ac2_collapses allergies/medical_notes/photo_url to presence markers — raw values never present', () => {
    const after = redactChildForAudit({
      id: 'child-1',
      motherId: 'mother-1',
      name: 'Mariam',
      dateOfBirth: '2022-01-01',
      allergies: 'peanuts, penicillin',
      medicalNotes: 'asthma — inhaler twice daily',
      specialNeeds: 'needs quiet space',
      preferences: 'likes drawing',
      photoUrl: 'mother-1/child-1/photo.jpg',
    });
    const json = JSON.stringify(after);
    expect(json).not.toContain('peanuts');
    expect(json).not.toContain('penicillin');
    expect(json).not.toContain('asthma');
    expect(json).not.toContain('inhaler');
    expect(json).not.toContain('photo.jpg');
    expect(after.allergies).toEqual({ set: true });
    expect(after.medicalNotes).toEqual({ set: true });
    expect(after.photoUrl).toEqual({ set: true });
    // non-sensitive fields ARE retained for a useful trail
    expect(after.name).toBe('Mariam');
    expect(after.specialNeeds).toBe('needs quiet space');
  });

  it('ac1_null sensitive fields stay null (nothing to redact)', () => {
    const after = redactChildForAudit({
      id: 'c', motherId: 'm', name: 'N', dateOfBirth: '2024-01-01',
      allergies: null, medicalNotes: null, specialNeeds: null, preferences: null, photoUrl: null,
    });
    expect(after.allergies).toBeNull();
    expect(after.medicalNotes).toBeNull();
    expect(after.photoUrl).toBeNull();
  });
});
