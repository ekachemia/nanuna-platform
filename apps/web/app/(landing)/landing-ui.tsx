import { Children, type CSSProperties, type ReactNode } from "react";

/**
 * Shared visual primitives for the landing (ported from the design's app-ui.jsx):
 * the Nanuna logo mark + wordmark, the sticker badge, the squiggle underline,
 * and the decorative confetti dot field. All decorative-only; the confetti is
 * aria-hidden and the squiggle is presentational.
 */

/**
 * Convert Georgian Mkhedruli letters to Mtavruli ("uppercase" Georgian).
 * CSS `text-transform: uppercase` does nothing for Georgian, so we remap the
 * code points directly (Mkhedruli U+10D0–10FA → Mtavruli +0xBC0). Latin, digits,
 * punctuation and symbols (e.g. ✿) pass through untouched, so English labels are
 * unaffected (their uppercasing is handled by CSS text-transform).
 */
export function mtav(text: string): string {
  let out = "";
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    out += c >= 0x10d0 && c <= 0x10fa ? String.fromCodePoint(c + 0xbc0) : ch;
  }
  return out;
}

/** Apply mtav() to any string children while leaving element children (icons) intact. */
function mtavChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) =>
    typeof child === "string" ? mtav(child) : child,
  );
}

/** Water-drop logo glyph. */
export function NanunaMark({
  size = 26,
  color = "var(--green)",
}: {
  size?: number;
  color?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M16 3C11 9 9 13 9 18a7 7 0 0 0 14 0c0-5-2-9-7-15Z"
        fill={color}
      />
      <circle cx="16" cy="19" r="3" fill="#fff" opacity="0.9" />
    </svg>
  );
}

/** Logo lockup — glyph in a peach disc + "nanuna" wordmark. */
export function Logo({ light = false, size = 26 }: { light?: boolean; size?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
      <span
        style={{
          display: "grid",
          placeItems: "center",
          width: size + 14,
          height: size + 14,
          borderRadius: "50%",
          background: light ? "rgba(255,255,255,0.2)" : "var(--peach)",
        }}
      >
        <NanunaMark size={size - 4} color={light ? "#fff" : "var(--green)"} />
      </span>
      <span
        className="f-display"
        style={{
          fontSize: size,
          fontWeight: 700,
          color: light ? "#fff" : "var(--ink)",
          letterSpacing: "-0.01em",
        }}
      >
        nanuna
      </span>
    </div>
  );
}

/** Rounded pill "sticker" with a slight rotation and drop shadow. */
export function Sticker({
  children,
  rotate = -6,
  bg = "var(--coral)",
  color = "#fff",
  style,
}: {
  children: ReactNode;
  rotate?: number;
  bg?: string;
  color?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className="sticker"
      style={{ background: bg, color, transform: `rotate(${rotate}deg)`, ...style }}
    >
      {mtavChildren(children)}
    </span>
  );
}

/** Hand-drawn underline squiggle (decorative). */
export function Squiggle({ w = 200, color = "var(--coral)" }: { w?: number; color?: string }) {
  return (
    <svg
      width={w}
      height="13"
      viewBox="0 0 200 13"
      fill="none"
      preserveAspectRatio="none"
      style={{ display: "block" }}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 7 Q 25 1, 50 7 T 100 7 T 150 7 T 198 7"
        stroke={color}
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

export type ConfettiDot = {
  t: number;
  l?: string;
  r?: string;
  c: string;
  s: number;
  o?: number;
};

/** Scattered decorative dots (aria-hidden). */
export function Confetti({ dots }: { dots: ConfettiDot[] }) {
  return (
    <>
      {dots.map((d, i) => (
        <span
          key={i}
          aria-hidden="true"
          style={{
            position: "absolute",
            top: d.t,
            left: d.l,
            right: d.r,
            width: d.s,
            height: d.s,
            borderRadius: "50%",
            background: d.c,
            opacity: d.o ?? 0.85,
            pointerEvents: "none",
          }}
        />
      ))}
    </>
  );
}
