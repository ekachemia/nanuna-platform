"use client";

import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";
import { Arrow } from "./icons";
import { telHref } from "./site";

/** "Come to Nanuna": mushroom band with the closing call to action and contact rows. */
export function Visit() {
  const t = useT();
  const phone = t("landing.c.phone");
  return (
    <section className="visit" id="visit" aria-labelledby="h-visit">
      <div className="wrap g12">
        <div className="visit-l">
          <h2 className="d big" id="h-visit">
            {t("landing.foot.title")}
          </h2>
          <p className="visit-sub">{t("landing.foot.sub")}</p>
          <Link className="btn btn-iv" href="/book">
            {t("landing.cta.join")}
            <Arrow />
          </Link>
        </div>
        <div className="visit-r">
          <p className="it ey-it on-c">{t("landing.visit.eyebrow")}</p>
          <p className="vrow">{t("landing.c.addr")}</p>
          <p className="vrow">{t("landing.visit.hours")}</p>
          <p className="vrow">
            <a href={telHref(phone)}>{phone}</a>
          </p>
        </div>
      </div>
    </section>
  );
}
