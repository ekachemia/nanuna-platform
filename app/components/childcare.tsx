"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";

/** Three info cards (owner, Dec 22): conditions, hourly pricing, age group. */
const CARDS: { icon: "family" | "clock" | "child"; title: MessageKey; lines: MessageKey[] }[] = [
  { icon: "family", title: "landing.care.c1.t", lines: ["landing.care.c1.d"] },
  { icon: "clock", title: "landing.care.c2.t", lines: ["landing.care.c2.l1", "landing.care.c2.l2"] },
  { icon: "child", title: "landing.care.c3.t", lines: ["landing.care.c3.d"] },
];

/** Minimal line icons in the site's style (1.5px teal strokes). Decorative. */
function CardIcon({ name }: { name: "family" | "clock" | "child" }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      {name === "family" && (
        <g {...common}>
          <circle cx="8.5" cy="6.5" r="2.8" />
          <path d="M3.5 20v-2.2a5 5 0 0 1 10 0V20" />
          <circle cx="17" cy="10.5" r="2" />
          <path d="M14.2 20v-1.2a2.8 2.8 0 0 1 5.6 0V20" />
        </g>
      )}
      {name === "clock" && (
        <g {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </g>
      )}
      {name === "child" && (
        <g {...common}>
          <circle cx="12" cy="13" r="7" />
          <path d="M12 6c0-1.7 1.3-2.8 2.8-2.4" />
          <path d="M9.6 15.6c1.3 1 3.5 1 4.8 0" />
          <circle cx="9.6" cy="12" r=".6" fill="currentColor" />
          <circle cx="14.4" cy="12" r=".6" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}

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
              <span className="care-ic">
                <CardIcon name={card.icon} />
              </span>
              <h3 className="d care-ct">{t(card.title)}</h3>
              {card.lines.length === 1 ? (
                <p className="care-cd">{t(card.lines[0]!)}</p>
              ) : (
                <ul className="care-cd care-price">
                  {card.lines.map((line) => (
                    <li key={line}>{t(line)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
