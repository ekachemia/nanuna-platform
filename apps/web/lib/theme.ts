/**
 * Coral Crush token references for use in TS/TSX (mirrors app/globals.css CSS variables).
 * Source of truth: brand/coral_crush.md. Keep in sync with :root in globals.css.
 */
export const coralCrush = {
  // core
  peach: "#FFDED2",
  coral: "#FF7A59", // accent — CTAs
  salmon: "#F0A28C",
  teal: "#0E8C8B", // primary — structure
  // states
  primaryHover: "#0A6E6D",
  primaryTint: "#E0F0EF",
  accentHover: "#E85C3C",
  accentTint: "#FFE7DF",
  // neutrals
  ink: "#0C2B2B",
  body: "#3D4B4A",
  muted: "#7E8C8A",
  border: "#ECE0D9",
  surface: "#FFFFFF",
  bg: "#FFF8F4",
  // semantic
  success: "#2E9E7A",
  warning: "#E8A33D",
  error: "#D64545",
} as const;

export type CoralCrushToken = keyof typeof coralCrush;

/** Returns the `var(--…)` CSS reference for a token name (e.g. "teal" → "var(--color-teal)"). */
export function cssVar(token: CoralCrushToken): string {
  return `var(--color-${token})`;
}
