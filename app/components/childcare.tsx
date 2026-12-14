"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";

const FACTS: MessageKey[] = ["landing.care.f1", "landing.care.f2", "landing.care.f3", "landing.care.f4"];

/** Childcare: text + arched portrait with the "safe & fun!" sticker, then four facts. */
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
          <p className="body">{t("landing.care.body")}</p>
        </div>
        <figure className="care-fig">
          <Picture image={images.care} ratio="4 / 5" arch sizes="(max-width: 760px) 92vw, (max-width: 1099px) 40vw, 520px" />
          <span className="safe it">{t("landing.sticker.safe")}</span>
        </figure>
        <ul className="facts">
          {FACTS.map((key) => (
            <li key={key} className="fact d rv">
              {t(key)}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
