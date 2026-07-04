/**
 * us_childcare_metering — the §8/§M+1 metering RULES as pure, deterministic
 * functions (tech.md §Typed Contract Slot). Kept free of DB/DI so the money-path
 * correctness core is unit-tested in isolation on every boundary (AC-2, EDGE-2/3).
 *
 * The whole billed amount is derived here from ONLY the authoritative
 * check_in_at/check_out_at timestamps and the configured rate — never from any
 * client-supplied duration (§M+3.4, threat model).
 */

/** §M+1 / D-5b — launch default: ₾20 per child-hour = 2000 tetri. */
export const DEFAULT_CHILDCARE_RATE_TETRI = 2000;

/**
 * §8 metered minutes: round UP to the next 30-minute bucket, with a 30-minute
 * floor. A duration exactly on a boundary bills its OWN bucket, not the next
 * (EDGE-3) — only times strictly over a boundary round up. Elapsed is ceil'd to a
 * whole minute first so a sub-minute overrun still counts (never truncated down).
 */
export function meterMinutes(checkInAt: Date, checkOutAt: Date): number {
  const elapsedMin = Math.ceil((checkOutAt.getTime() - checkInAt.getTime()) / 60_000);
  const nonNegative = Math.max(0, elapsedMin);
  return Math.max(30, Math.ceil(nonNegative / 30) * 30);
}

/**
 * §M+1 billed amount in INTEGER TETRI (minor units), VAT-inclusive:
 * (metered_minutes / 60) * hourlyRateTetri, rounded to whole tetri. Matches the
 * tetri money model used by line_items.amount_gel / visits.total_gel.
 */
export function billedGelTetri(meteredMinutes: number, hourlyRateTetri: number): number {
  return Math.round((meteredMinutes / 60) * hourlyRateTetri);
}

/**
 * §M+1 / D-5b — the configurable childcare rate, read at RUNTIME from
 * env CHILDCARE_RATE_TETRI, falling back to the documented default (2000 tetri)
 * when unset, non-numeric, or non-positive. The default is never hardcoded into
 * the compute — it lives here so the business can override it without a code change
 * (RISK-2).
 */
export function childcareRateTetri(): number {
  const raw = process.env.CHILDCARE_RATE_TETRI;
  if (raw === undefined) return DEFAULT_CHILDCARE_RATE_TETRI;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_CHILDCARE_RATE_TETRI;
  return Math.round(parsed);
}

/**
 * Human-readable rounded-duration label for the line-item description
 * (e.g. "1h 30m", "30m"). Reads the metered (billed) minutes, not raw elapsed,
 * so the tab reflects what the mother is charged for.
 */
export function formatMeteredDuration(meteredMinutes: number): string {
  const h = Math.floor(meteredMinutes / 60);
  const m = meteredMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
