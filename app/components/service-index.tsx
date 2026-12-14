"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { Arrow } from "./icons";

const ROWS: { href: string; name: MessageKey; desc: MessageKey }[] = [
  { href: "#salon", name: "landing.svc.salon", desc: "landing.svc.salon.b" },
  { href: "#care", name: "landing.svc.kids", desc: "landing.svc.kids.b" },
  { href: "#cafe", name: "landing.svc.cafe", desc: "landing.svc.cafe.b" },
  { href: "#shop", name: "landing.svc.shop", desc: "landing.svc.shop.b" },
];

/** "What we offer": numbered index of the four sections, in page order. */
export function ServiceIndex() {
  const t = useT();
  return (
    <section className="idx" id="services" aria-labelledby="h-idx">
      <div className="wrap g12">
        <div className="idx-head">
          <p className="lbl">{t("landing.services.eyebrow")}</p>
          <h2 className="d h2" id="h-idx">
            {t("landing.services.title")}
          </h2>
        </div>
        <ul className="idx-list">
          {ROWS.map((row, i) => (
            <li key={row.href}>
              <a className="idx-row rv" href={row.href}>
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
