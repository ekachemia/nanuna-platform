import { describe, expect, it } from 'vitest';
import {
  UpdateChildRequest,
  diffChildForAudit,
  type EditableChildFields,
} from '../../src/modules/profiles/dto/child.dto.js';

// ---------------------------------------------------------------------------
// us_edit_child_profile [layer=be] — pure DTO + diff/redaction logic. No DB.
// Covers the §M+2 redaction contract (AC-2) and the change-detection that drives
// "every field-changing edit audits" (EDGE-3) and "no-op writes nothing".
// ---------------------------------------------------------------------------

const base: EditableChildFields = {
  name: 'Mariam',
  dateOfBirth: '2021-01-01',
  allergies: 'peanuts',
  medicalNotes: 'asthma — inhaler',
  specialNeeds: 'quiet space',
  preferences: 'drawing',
  photoUrl: 'mom/child/photo.jpg',
};

describe('UpdateChildRequest validation (AC-1)', () => {
  it('accepts a partial patch (one field)', () => {
    const r = UpdateChildRequest.safeParse({ preferences: 'singing' });
    expect(r.success).toBe(true);
  });

  it('accepts null to CLEAR a sensitive field (EDGE-4)', () => {
    const r = UpdateChildRequest.safeParse({ allergies: null });
    expect(r.success).toBe(true);
  });

  it('rejects a blank name (merged result must stay valid)', () => {
    const r = UpdateChildRequest.safeParse({ name: '   ' });
    expect(r.success).toBe(false);
  });

  it('rejects a future dateOfBirth', () => {
    const next = new Date();
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    const r = UpdateChildRequest.safeParse({ dateOfBirth: next.toISOString().slice(0, 10) });
    expect(r.success).toBe(false);
  });

  it('rejects over-limit free text', () => {
    const r = UpdateChildRequest.safeParse({ medicalNotes: 'x'.repeat(2001) });
    expect(r.success).toBe(false);
  });

  it('an empty patch parses (a no-op is the service’s concern, not validation)', () => {
    expect(UpdateChildRequest.safeParse({}).success).toBe(true);
  });
});

describe('diffChildForAudit — change detection (EDGE-3) + redaction (AC-2, §M+2)', () => {
  it('a non-sensitive-only change is detected and recorded VERBATIM', () => {
    const after = { ...base, preferences: 'singing' };
    const d = diffChildForAudit(base, after);
    expect(d.changedFields).toEqual(['preferences']);
    expect(d.before).toEqual({ preferences: 'drawing' });
    expect(d.after).toEqual({ preferences: 'singing' });
  });

  it('a sensitive change is recorded as a presence MARKER, never the raw value', () => {
    const after = { ...base, allergies: 'shellfish', medicalNotes: 'eczema' };
    const d = diffChildForAudit(base, after);
    expect(d.changedFields.sort()).toEqual(['allergies', 'medicalNotes']);
    const json = JSON.stringify(d);
    expect(json).not.toContain('peanuts');
    expect(json).not.toContain('shellfish');
    expect(json).not.toContain('asthma');
    expect(json).not.toContain('eczema');
    expect(json).not.toContain('inhaler');
    expect(d.before.allergies).toEqual({ set: true });
    expect(d.after.allergies).toEqual({ set: true });
  });

  it('clearing a sensitive field is a real change: before {set:true} → after null (EDGE-4)', () => {
    const after = { ...base, allergies: null };
    const d = diffChildForAudit(base, after);
    expect(d.changedFields).toEqual(['allergies']);
    expect(d.before.allergies).toEqual({ set: true });
    expect(d.after.allergies).toBeNull();
  });

  it('a photo replace never leaks the path into before/after', () => {
    const after = { ...base, photoUrl: 'mom/child/new.png' };
    const d = diffChildForAudit(base, after);
    const json = JSON.stringify(d);
    expect(json).not.toContain('photo.jpg');
    expect(json).not.toContain('new.png');
    expect(d.before.photoUrl).toEqual({ set: true });
    expect(d.after.photoUrl).toEqual({ set: true });
  });

  it('no change ⇒ empty diff (drives the true no-op: no row write, no audit)', () => {
    const d = diffChildForAudit(base, { ...base });
    expect(d.changedFields).toEqual([]);
    expect(d.before).toEqual({});
    expect(d.after).toEqual({});
  });
});
