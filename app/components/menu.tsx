"use client";

import { useState } from "react";
import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { Bloom, Plus } from "./icons";

type Item = { n: MessageKey; d: MessageKey };
type Bar = {
  id: "a" | "k" | "s";
  title: MessageKey;
  sub?: MessageKey;
  dishes: Item[];
  drinksLabel?: MessageKey;
  drinks?: Item[];
};

const item = (base: string) => ({ n: `${base}.n` as MessageKey, d: `${base}.d` as MessageKey });

const BARS: Bar[] = [
  {
    id: "a",
    title: "landing.menu.adults.title",
    dishes: ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"].map((k) => item(`landing.menu.${k}`)),
    drinksLabel: "landing.menu.adults.drinks",
    drinks: ["ad1", "ad2", "ad3"].map((k) => item(`landing.menu.${k}`)),
  },
  {
    id: "k",
    title: "landing.menu.kids.title",
    dishes: ["k1", "k2", "k3", "k4", "k5", "k6"].map((k) => item(`landing.menu.${k}`)),
    drinksLabel: "landing.menu.kids.drinks",
    drinks: ["kd1", "kd2", "kd3", "kd4"].map((k) => item(`landing.menu.${k}`)),
  },
  {
    id: "s",
    title: "landing.menu.sweets.title",
    sub: "landing.menu.sweets.sub",
    dishes: ["s1", "s2"].map((k) => item(`landing.menu.${k}`)),
  },
];

/**
 * Café menu: three bars, closed by default, one open at a time (accordion).
 * Rendered inside the café's green band (owner, Dec 15), under the photo and text.
 * Desktop: the open list spans the row under all three bars.
 * Phone: CSS `order` puts each list directly under its own bar.
 * (`landing.bar.allergen` is deliberately not rendered.)
 */
export function Menu() {
  const t = useT();
  const [open, setOpen] = useState<Bar["id"] | null>(null);

  return (
    <div className="mn-in" role="region" aria-labelledby="h-menu">
        <div className="mn-hd">
          <h3 className="d h2" id="h-menu">
            {t("landing.bar.menu")}
          </h3>
        </div>
        <div className="mn-g">
          {BARS.map((bar) => {
            const isOpen = open === bar.id;
            return (
              <button
                key={bar.id}
                type="button"
                id={`mn-c-${bar.id}`}
                className={`mn-card c-${bar.id}${isOpen ? " on" : ""}`}
                aria-expanded={isOpen}
                aria-controls={`mn-p-${bar.id}`}
                onClick={() => setOpen(isOpen ? null : bar.id)}
              >
                <span className="d mn-ct">{t(bar.title)}</span>
                <span className="mn-ic">
                  <Plus />
                </span>
              </button>
            );
          })}
          {BARS.map((bar) => (
            <div
              key={bar.id}
              id={`mn-p-${bar.id}`}
              role="region"
              aria-labelledby={`mn-c-${bar.id}`}
              className={`mn-panel p-${bar.id}${bar.drinks ? "" : " solo"}`}
              hidden={open !== bar.id}
            >
              {bar.sub && <p className="mn-sub">{t(bar.sub)}</p>}
              <div className="mn-dishes">
                {bar.dishes.map((dish) => (
                  <div key={dish.n}>
                    <h3 className="mn-n">{t(dish.n)}</h3>
                    <p className="mn-d">{t(dish.d)}</p>
                  </div>
                ))}
              </div>
              {bar.drinks && bar.drinksLabel && (
                <div className="mn-drinks">
                  <p className="lbl">
                    <Bloom />
                    <span>{t(bar.drinksLabel)}</span>
                  </p>
                  {bar.drinks.map((drink) => (
                    <div key={drink.n} className="drink">
                      <h3 className="mn-n">{t(drink.n)}</h3>
                      <p className="mn-d">{t(drink.d)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
    </div>
  );
}
