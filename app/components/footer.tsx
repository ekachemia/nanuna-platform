"use client";

import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";
import { INSTAGRAM_URL, sectionHref, telHref } from "./site";

export function Footer({ onHome }: { onHome: boolean }) {
  const t = useT();
  const phone = t("landing.c.phone");
  const s = (id: string) => sectionHref(id, onHome);
  return (
    <footer className="ft">
      <div className="wrap">
        <div className="g12 ft-g">
          <div className="ft-brand">
            <img className="ft-logo" src="/brand/nanuna-logo-ivory.png" alt="Nanuna" width={720} height={252} />
            <p className="ft-desc">{t("landing.f.desc")}</p>
            <p className="ft-desc">{t("landing.c.addr")}</p>
          </div>
          <div className="ft-col ft-c1">
            <h3>{t("landing.f.col1")}</h3>
            <a href={s("salon")}>{t("landing.f.col1.a")}</a>
            <a href={s("salon")}>{t("landing.f.col1.b")}</a>
            <Link href="/book">{t("landing.f.col1.c")}</Link>
          </div>
          <div className="ft-col ft-c2">
            <h3>{t("landing.f.col2")}</h3>
            <a href={s("care")}>{t("landing.f.col2.a")}</a>
            <a href={s("care")}>{t("landing.f.col2.b")}</a>
            <a href={s("services")}>{t("landing.f.col2.c")}</a>
          </div>
          <div className="ft-col ft-c3">
            <h3>{t("landing.f.col3")}</h3>
            <a href={telHref(phone)}>{phone}</a>
            <a href={INSTAGRAM_URL} rel="noopener">
              {t("landing.c.ig")}
            </a>
          </div>
        </div>
        <div className="ft-b">
          <span>{t("landing.foot.copy")}</span>
        </div>
      </div>
    </footer>
  );
}
