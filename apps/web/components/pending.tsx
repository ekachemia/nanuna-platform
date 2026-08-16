"use client";

import { useEffect, useState } from "react";

/**
 * Feedback for a request that may take a long time.
 *
 * The API sleeps when idle (Render free plan), so the first request after a
 * quiet spell waits for the server to boot — measured at ~22s versus ~0.13s
 * warm. A disabled button with swapped label is enough for a fast request, but
 * over that long it reads as frozen and people reload, which starts the wait
 * over. Two things fix that: something moving, and an honest explanation.
 */

/**
 * A small spinning ring. Decorative — the button already carries aria-busy and
 * a text label, so this is hidden from screen readers.
 *
 * Respects prefers-reduced-motion via CSS: the ring stops rotating and simply
 * shows as a static ring rather than disappearing, so there is still a visible
 * "working" marker.
 */
export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <span
      className="spinner"
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

/**
 * True once `pending` has been continuously true for `afterMs`.
 *
 * Used to reveal a "this can take a moment" line only when the wait is actually
 * long — a fast request never shows it, so the message keeps its meaning.
 * Resets the moment `pending` goes false.
 */
export function useSlowPending(pending: boolean, afterMs = 4000): boolean {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!pending) {
      setSlow(false);
      return;
    }
    const id = setTimeout(() => setSlow(true), afterMs);
    return () => clearTimeout(id);
  }, [pending, afterMs]);

  return slow;
}
