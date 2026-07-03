import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CHILDCARE_RATE_TETRI,
  billedGelTetri,
  childcareRateTetri,
  meterMinutes,
} from '../../src/modules/childcare/metering.js';

// ---------------------------------------------------------------------------
// us_childcare_metering [layer=be] — the §8/§M+1 rounding + rate rules as PURE
// deterministic functions (tech.md §Test Charter boundary cases + typed
// contract). No DB — these are the correctness core the money path rides on.
//   metered_minutes = max(30, ceil(elapsed/30)*30) — round UP to 30, min 30.
//   billed_gel      = (metered_minutes/60) * rate, integer tetri, VAT-inclusive.
// A boundary duration bills its OWN bucket, not the next (EDGE-3).
// ---------------------------------------------------------------------------

const at = (ms: number): Date => new Date(ms);
const minutesApart = (min: number): [Date, Date] => {
  const inAt = at(1_700_000_000_000);
  return [inAt, at(inAt.getTime() + min * 60_000)];
};

describe('meterMinutes — round up to 30, minimum 30 (§8, AC-2)', () => {
  it('ac2_sub_minimum_12min_bills_the_30min_floor', () => {
    // EDGE-2: under 30 min ⇒ the 30-minute minimum, never a free/near-zero charge.
    const [i, o] = minutesApart(12);
    expect(meterMinutes(i, o)).toBe(30);
  });

  it('ac2_zero_duration_still_bills_the_30min_floor', () => {
    const [i, o] = minutesApart(0);
    expect(meterMinutes(i, o)).toBe(30);
  });

  it('ac2_exactly_30min_bills_its_own_bucket_not_the_next', () => {
    // EDGE-3: on-boundary bills that bucket (30), not 60.
    const [i, o] = minutesApart(30);
    expect(meterMinutes(i, o)).toBe(30);
  });

  it('ac2_30min_01s_rounds_up_to_60', () => {
    const i = at(1_700_000_000_000);
    const o = at(i.getTime() + 30 * 60_000 + 1_000); // 30m01s
    expect(meterMinutes(i, o)).toBe(60);
  });

  it('edge3_exactly_60min_bills_its_own_bucket_60_not_90', () => {
    const [i, o] = minutesApart(60);
    expect(meterMinutes(i, o)).toBe(60);
  });

  it('edge3_60min_01s_rounds_up_to_90', () => {
    const i = at(1_700_000_000_000);
    const o = at(i.getTime() + 60 * 60_000 + 1_000); // 60m01s
    expect(meterMinutes(i, o)).toBe(90);
  });

  it('ac2_1h05m_rounds_up_to_90', () => {
    const [i, o] = minutesApart(65);
    expect(meterMinutes(i, o)).toBe(90);
  });

  it('ac2_45min_rounds_up_to_60', () => {
    const [i, o] = minutesApart(45);
    expect(meterMinutes(i, o)).toBe(60);
  });

  it('ac2_sub_minute_elapsed_ceils_to_a_minute_then_to_the_30_floor', () => {
    const i = at(1_700_000_000_000);
    const o = at(i.getTime() + 40_000); // 40s
    expect(meterMinutes(i, o)).toBe(30);
  });
});

describe('billedGelTetri — (metered/60) * rate, integer tetri, VAT-inclusive (§M+1, AC-2)', () => {
  it('ac2_90min_at_default_rate_is_1_5x_rate', () => {
    // 90 min = 1.5 child-hours; 1.5 * 2000 = 3000 tetri = ₾30.
    expect(billedGelTetri(90, DEFAULT_CHILDCARE_RATE_TETRI)).toBe(3000);
  });

  it('ac2_60min_at_default_rate_is_one_child_hour_2000', () => {
    expect(billedGelTetri(60, DEFAULT_CHILDCARE_RATE_TETRI)).toBe(2000);
  });

  it('ac2_30min_floor_at_default_rate_is_half_hour_1000', () => {
    expect(billedGelTetri(30, DEFAULT_CHILDCARE_RATE_TETRI)).toBe(1000);
  });

  it('m1_default_rate_45min_stay_rounds_to_60_then_bills_2000_tetri', () => {
    // §M+1 documented default: 45 min → rounds to 1h → ₾20 = 2000 tetri.
    const [i, o] = minutesApart(45);
    expect(billedGelTetri(meterMinutes(i, o), DEFAULT_CHILDCARE_RATE_TETRI)).toBe(2000);
  });

  it('m1_result_is_always_an_integer_number_of_tetri', () => {
    // 90 min at a rate not divisible by 2 still yields whole tetri (rounded).
    const v = billedGelTetri(90, 1999);
    expect(Number.isInteger(v)).toBe(true);
    expect(v).toBe(Math.round((90 / 60) * 1999));
  });
});

describe('childcareRateTetri — configurable, default 2000 (§M+1, D-5b, RISK-2)', () => {
  const prev = process.env.CHILDCARE_RATE_TETRI;

  beforeEach(() => {
    delete process.env.CHILDCARE_RATE_TETRI;
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.CHILDCARE_RATE_TETRI;
    else process.env.CHILDCARE_RATE_TETRI = prev;
  });

  it('m1_unset_falls_back_to_the_documented_default_2000', () => {
    expect(childcareRateTetri()).toBe(2000);
    expect(DEFAULT_CHILDCARE_RATE_TETRI).toBe(2000);
  });

  it('m1_override_is_honored_at_runtime', () => {
    process.env.CHILDCARE_RATE_TETRI = '2500';
    expect(childcareRateTetri()).toBe(2500);
  });

  it('m1_invalid_or_non_positive_override_falls_back_to_default', () => {
    process.env.CHILDCARE_RATE_TETRI = 'not-a-number';
    expect(childcareRateTetri()).toBe(2000);
    process.env.CHILDCARE_RATE_TETRI = '0';
    expect(childcareRateTetri()).toBe(2000);
    process.env.CHILDCARE_RATE_TETRI = '-100';
    expect(childcareRateTetri()).toBe(2000);
  });
});
