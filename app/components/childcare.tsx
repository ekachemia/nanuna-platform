"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";

/** Three info columns (owner, Dec 22): conditions, hourly pricing, age group. No icons. */
const CARDS: { title: MessageKey; lines: MessageKey[] }[] = [
  { title: "landing.care.c1.t", lines: ["landing.care.c1.d"] },
  { title: "landing.care.c2.t", lines: ["landing.care.c2.l1", "landing.care.c2.l2"] },
  { title: "landing.care.c3.t", lines: ["landing.care.c3.d"] },
];

/**
 * Childcare (owner, Dec 15): hero-style, mirrored. On the left a light pink-beige
 * block bleeding to the page edge with the arched photo and the "safe & fun!"
 * sticker; text on the right; three info cards below (owner, Dec 22).
 */
export function Childcare() {
  const t = useT();
  return (
    <section className="care" id="care" aria-labelledby="h-care">
      <div className="wrap g12">
        <div className="care-txt">
          <p className="lbl">
            <Bloom />
            <span>{t("landing.care.eyebrow")}</span>
          </p>
          <h2 className="d h2" id="h-care">
            {t("landing.care.title")}
          </h2>
          <p className="care-hook">{t("landing.care.hook")}</p>
          <p className="body">{t("landing.care.body")}</p>
        </div>
        <div className="care-vis">
          <div className="care-bg" />
          <figure className="care-fig">
            <Picture image={images.care} ratio="4 / 5" arch sizes="(max-width: 760px) 70vw, (max-width: 1099px) 40vw, 440px" />
            <span className="safe it">{t("landing.sticker.safe")}</span>
          </figure>
        </div>
        <ul className="care-cards">
          {CARDS.map((card) => (
            <li key={card.title} className="care-card">
              <h3 className="d care-ct">{t(card.title)}</h3>
              {card.lines.length === 1 ? (
                <p className="care-cd">{t(card.lines[0]!)}</p>
              ) : (
                <ul className="care-cd care-price">
                  {card.lines.map((line) => {
                    // "First hour — 25 GEL": the amount after the dash is set larger.
                    const [label, amount] = t(line).split(" — ");
                    return (
                      <li key={line}>
                        <span>{label}</span>
                        {amount && <span className="amt">{amount}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
