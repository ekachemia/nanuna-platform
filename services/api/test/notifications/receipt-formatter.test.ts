import { describe, expect, it } from 'vitest';
import { formatGel, receiptDedupeKeyFor } from '../../src/modules/notifications/dto/receipt.dto.js';

// ---------------------------------------------------------------------------
// us_receipt_email [layer=be] — pure money-formatter unit tests (no DB).
//
// BLOCKING FIX F-1 (§M+1): money is stored as INTEGER MINOR UNITS (tetri); it is
// FORMATTED for display as `₾ = tetri / 100`, two decimals — NOT rendered verbatim
// (rendering the integer overstated every amount 100×). The value stays billing's
// (never recomputed, OOS-1); only the presentation divides by 100.
// ---------------------------------------------------------------------------

describe('f1_formatGel formats tetri → GEL, dividing by 100 (BLOCKING FIX F-1)', () => {
  it('f1_12345 tetri renders ₾123.45 — NOT ₾12345.00', () => {
    expect(formatGel(12345)).toBe('₾123.45');
    expect(formatGel(12345)).not.toBe('₾12345.00');
  });

  it('f1_5000 tetri renders ₾50.00', () => {
    expect(formatGel(5000)).toBe('₾50.00');
  });

  it('f1_0 tetri renders ₾0.00', () => {
    expect(formatGel(0)).toBe('₾0.00');
  });

  it('f1_always two decimals (100 tetri = ₾1.00, 1 tetri = ₾0.01)', () => {
    expect(formatGel(100)).toBe('₾1.00');
    expect(formatGel(1)).toBe('₾0.01');
    expect(formatGel(99)).toBe('₾0.99');
  });
});

describe('d3_receiptDedupeKeyFor is keyed per settled visit (D-3)', () => {
  it('d3_key is settlement_receipt:<visit_id>', () => {
    expect(receiptDedupeKeyFor('abc-123')).toBe('settlement_receipt:abc-123');
  });
});
