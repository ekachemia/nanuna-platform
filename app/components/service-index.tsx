"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images } from "../../lib/home-images";
import { Arrow } from "./icons";
import { Picture } from "./picture";

const ROWS: { href: string; name: MessageKey; desc: MessageKey }[] = [
  { href: "#salon", name: "landing.svc.salon", desc: "landing.svc.salon.b" },
  { href: "#care", name: "landing.svc.kids", desc: "landing.svc.kids.b" },
  { href: "#cafe", name: "landing.svc.cafe", desc: "landing.svc.cafe.b" },
  { href: "#shop", name: "landing.svc.shop", desc: "landing.svc.shop.b" },
];

/**
 * "What we offer" (owner, Dec 15): photo on the left, heading in a mushroom
 * band on the right, the four numbered rows under it. On desktop the photo
 * spans both the heading and the list, so it ends exactly where the list ends.
 * Tablet/phone: heading, photo, list stacked. Styles: "offer" block in globals.css.
 */
export function ServiceIndex() {
  const t = useT();
  return (
    <section className="offer" id="services" aria-labelledby="h-idx">
      <div className="wrap g12 offer-g">
        <figure className="offer-fig">
          <Picture image={images.offer} sizes="(max-width: 1099px) 92vw, 45vw" />
          <span className="mm it">{t("landing.salon.sticker")}</span>
        </figure>
        <div className="offer-head">
          <p className="it ey-it on-c">{t("landing.services.eyebrow")}</p>
          <h2 className="d h2 on-c" id="h-idx">
            {t("landing.services.title")}
          </h2>
        </div>
        <ul className="idx-list offer-list">
          {ROWS.map((row, i) => (
            <li key={row.href}>
              <a className="idx-row" href={row.href}>
                <span className="idx-no">{String(i + 1).padStart(2, "0")}</span>
                <span className="d idx-name">{t(row.name)}</span>
                <span className="idx-desc">{t(row.desc)}</span>
                <Arrow className="idx-arr" stroke={1.3} />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
