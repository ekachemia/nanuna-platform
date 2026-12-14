"use client";

import { Fragment } from "react";
import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { Bloom } from "./icons";

const ITEMS: MessageKey[] = [
  "landing.ticker.a",
  "landing.ticker.b",
  "landing.ticker.c",
  "landing.ticker.d",
  "landing.ticker.e",
];

/**
 * Teal marquee. The group is rendered twice so the loop is seamless; the copy
 * is hidden from screen readers. Pauses on hover; stops under reduced motion (CSS).
 */
export function Ticker() {
  const t = useT();
  const group = (hidden: boolean) => (
    <div className="tick-g" aria-hidden={hidden || undefined}>
      {ITEMS.map((key) => (
        <Fragment key={key}>
          <span className="tick-i it">{t(key)}</span>
          <Bloom />
        </Fragment>
      ))}
    </div>
  );
  return (
    <div className="tick">
      <div className="tick-tr">
        {group(false)}
        {group(true)}
      </div>
    </div>
  );
}
