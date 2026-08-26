import type { SVGProps } from "react";

/**
 * Shop-band category artwork — one illustration per product card.
 *
 * No product photography exists yet, and the shop sells one-off pieces rather
 * than a fixed catalog, so photographing "a candle" would show something that
 * may not be in stock. These draw the CATEGORY instead: ceramics for the
 * handmade card, a candle and diffuser for fragrance, a cup and folded linen
 * for home. They swap out for real photography the day it exists — the card
 * markup takes either.
 *
 * Drawn in the landing's own idiom: thin strokes, brand palette, soft fills.
 * The viewBox is deliberately wide (220x88) so the composition spreads across
 * the card's header band instead of floating as a small icon in the middle.
 */

type ArtProps = SVGProps<SVGSVGElement>;

function Art({ children, ...rest }: ArtProps) {
  return (
    <svg
      viewBox="0 0 220 88"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block" }}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Handmade & one of a kind — a thrown vase, a wide bowl, a small framed print. */
export const ArtHandmade = (p: ArtProps) => (
  <Art {...p}>
    {/* tall vase with two stems */}
    <path
      d="M42 30c0 6-7 9-7 18s6 12 6 19c0 4-4 7-11 7s-11-3-11-7c0-7 6-10 6-19s-7-12-7-18c0-4 5-6 12-6s12 2 12 6Z"
      fill="var(--coral-soft)"
      stroke="var(--coral)"
      strokeWidth="2.2"
    />
    <path d="M20 44h22" stroke="var(--coral)" strokeWidth="1.6" opacity="0.65" />
    <path
      d="M30 24V6M30 14c-5-1-8-5-8-9 4 0 8 3 8 6M30 17c5-2 8-6 8-10-4 0-8 3-8 6"
      stroke="var(--green)"
      strokeWidth="2.1"
    />

    {/* wide bowl */}
    <ellipse
      cx="110"
      cy="52"
      rx="30"
      ry="6"
      fill="var(--surface)"
      stroke="var(--green)"
      strokeWidth="2.2"
    />
    <path
      d="M80 52c0 14 13 22 30 22s30-8 30-22"
      fill="var(--green-soft)"
      stroke="var(--green)"
      strokeWidth="2.2"
    />
    <path d="M88 62h44" stroke="var(--green)" strokeWidth="1.6" opacity="0.55" />

    {/* framed print */}
    <rect
      x="164"
      y="18"
      width="44"
      height="50"
      rx="4"
      fill="var(--surface)"
      stroke="var(--mauve)"
      strokeWidth="2.2"
    />
    <path
      d="M170 60l11-14 8 8 6-7 8 13"
      stroke="var(--coral)"
      strokeWidth="2.1"
    />
    <circle cx="176" cy="31" r="4" fill="var(--gold)" />
  </Art>
);

/** Candles & fragrances — a lit jar candle, a reed diffuser, drifting scent. */
export const ArtCandles = (p: ArtProps) => (
  <Art {...p}>
    {/* flame */}
    <path
      d="M56 26c0-7-7-8-4-15-8 3-11 9-11 15 0 5 3 8 8 8s7-3 7-8Z"
      fill="var(--gold)"
      stroke="var(--coral-deep)"
      strokeWidth="1.9"
    />
    {/* jar candle */}
    <rect
      x="26"
      y="34"
      width="44"
      height="44"
      rx="7"
      fill="var(--coral-soft)"
      stroke="var(--coral)"
      strokeWidth="2.2"
    />
    <path d="M26 48h44" stroke="var(--coral)" strokeWidth="2" />
    <path d="M38 62h20" stroke="var(--coral)" strokeWidth="1.6" opacity="0.6" />

    {/* reed diffuser */}
    <path
      d="M108 42h30v27a9 9 0 0 1-9 9h-12a9 9 0 0 1-9-9V42Z"
      fill="var(--green-soft)"
      stroke="var(--green)"
      strokeWidth="2.2"
    />
    <rect
      x="116"
      y="34"
      width="14"
      height="8"
      rx="2"
      fill="var(--surface)"
      stroke="var(--green)"
      strokeWidth="2"
    />
    <path
      d="M123 34V8M123 22l12-13M123 24l-12-15"
      stroke="var(--mauve)"
      strokeWidth="2.1"
    />

    {/* essential-oil bottle */}
    <path
      d="M170 46h22v24a8 8 0 0 1-8 8h-6a8 8 0 0 1-8-8V46Z"
      fill="var(--peach)"
      stroke="var(--coral)"
      strokeWidth="2.2"
    />
    <rect
      x="176"
      y="38"
      width="10"
      height="8"
      rx="2"
      fill="var(--surface)"
      stroke="var(--coral)"
      strokeWidth="2"
    />
    {/* scent marks */}
    <path
      d="M204 30c4 4 4 8 0 12s-4 8 0 12"
      stroke="var(--mauve)"
      strokeWidth="2"
      opacity="0.8"
    />
  </Art>
);

/** For your home & you — a teacup on a saucer and a folded stack of linen. */
export const ArtHome = (p: ArtProps) => (
  <Art {...p}>
    {/* steam */}
    <path
      d="M46 26c3-4 3-8 0-12M62 26c3-4 3-8 0-12"
      stroke="var(--mauve)"
      strokeWidth="2.1"
    />
    {/* saucer */}
    <ellipse
      cx="60"
      cy="76"
      rx="40"
      ry="7"
      fill="var(--peach)"
      stroke="var(--coral)"
      strokeWidth="2.2"
    />
    {/* cup */}
    <path
      d="M30 34h48v18a20 20 0 0 1-20 20h-8a20 20 0 0 1-20-20V34Z"
      fill="var(--surface)"
      stroke="var(--green)"
      strokeWidth="2.2"
    />
    <path
      d="M78 40h7a9 9 0 0 1 0 18h-7"
      stroke="var(--green)"
      strokeWidth="2.2"
    />
    <path d="M30 43h48" stroke="var(--green)" strokeWidth="1.7" opacity="0.55" />

    {/* folded linen — three stacked towels */}
    <rect
      x="124"
      y="60"
      width="82"
      height="18"
      rx="6"
      fill="var(--green-soft)"
      stroke="var(--green)"
      strokeWidth="2.2"
    />
    <rect
      x="132"
      y="42"
      width="66"
      height="18"
      rx="6"
      fill="var(--coral-soft)"
      stroke="var(--coral)"
      strokeWidth="2.2"
    />
    <rect
      x="140"
      y="24"
      width="50"
      height="18"
      rx="6"
      fill="var(--surface)"
      stroke="var(--mauve)"
      strokeWidth="2.2"
    />
    <path d="M165 24v18" stroke="var(--mauve)" strokeWidth="1.7" opacity="0.6" />
    <path d="M165 42v18" stroke="var(--coral)" strokeWidth="1.7" opacity="0.5" />
  </Art>
);
