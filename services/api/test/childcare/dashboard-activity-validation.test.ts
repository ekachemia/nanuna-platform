import { describe, expect, it } from 'vitest';
import { LogActivityRequest } from '../../src/modules/childcare/dto/dashboard.dto.js';

// ---------------------------------------------------------------------------
// us_nanuna_dashboard [layer=be] — POST /v1/childcare/activity request-body
// validation (tech.md §Test Charter boundary: "Empty activity note ⇒ rejected
// with a validation error; no row written"). The ZodValidationPipe rejects a bad
// body BEFORE the service runs, so no custody_activity / audit_log row is ever
// written for an invalid note. These are pure-schema boundary cases derived by
// equivalence partitioning (valid / empty / whitespace-only) + a bad childId
// class — no DB needed.
// ---------------------------------------------------------------------------

const goodChildId = '11111111-1111-1111-1111-111111111111';

describe('LogActivityRequest — note boundary validation (AC-4)', () => {
  it('activityval_accepts_a_non_empty_note', () => {
    const parsed = LogActivityRequest.parse({ childId: goodChildId, note: 'Ate lunch well' });
    expect(parsed.note).toBe('Ate lunch well');
    expect(parsed.childId).toBe(goodChildId);
  });

  it('activityval_rejects_an_empty_note', () => {
    // min-1 boundary: the empty string is below the minimum length ⇒ rejected.
    const res = LogActivityRequest.safeParse({ childId: goodChildId, note: '' });
    expect(res.success).toBe(false);
  });

  it('activityval_rejects_a_whitespace_only_note', () => {
    // .trim() collapses a blank note to '' ⇒ below min-1 ⇒ rejected. Guards the
    // "looks non-empty but carries no care information" case.
    const res = LogActivityRequest.safeParse({ childId: goodChildId, note: '    ' });
    expect(res.success).toBe(false);
  });

  it('activityval_trims_surrounding_whitespace_on_a_valid_note', () => {
    // A note with content survives, trimmed — the stored care note is clean.
    const parsed = LogActivityRequest.parse({ childId: goodChildId, note: '  changed diaper  ' });
    expect(parsed.note).toBe('changed diaper');
  });

  it('activityval_rejects_a_non_uuid_childId', () => {
    // childId is validated as a uuid; a malformed id is rejected at the DTO
    // (the controller ParseUUIDPipe is a second guard on the path variant).
    const res = LogActivityRequest.safeParse({ childId: 'not-a-uuid', note: 'x' });
    expect(res.success).toBe(false);
  });

  it('activityval_rejects_a_missing_childId', () => {
    const res = LogActivityRequest.safeParse({ note: 'x' });
    expect(res.success).toBe(false);
  });
});
