"use client";

import { useT } from "../../lib/i18n/locale-context";
import { images } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";

/** Café: short teal band, text on the left, 4:3 photo bleeding right. The menu follows separately. */
export function Cafe() {
  const t = useT();
  return (
    <section className="cafe" id="cafe" aria-labelledby="h-cafe">
      <div className="wrap">
        <div className="g12 cafe-top">
          <div className="cafe-txt">
            <p className="lbl">
              <Bloom />
              <span>{t("landing.bar.eyebrow")}</span>
            </p>
            <h2 className="d h2 on-c" id="h-cafe">
              {t("landing.bar.title")}
            </h2>
            <p className="body">{t("landing.bar.body")}</p>
          </div>
          <figure className="cafe-fig">
            <Picture image={images.cafe} ratio="4 / 3" sizes="(max-width: 760px) 92vw, 50vw" />
          </figure>
        </div>
      </div>
    </section>
  );
}
