"use client";

import { useT } from "../../lib/i18n/locale-context";
import { images } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";
import { Menu } from "./menu";

/**
 * Café (owner, Dec 15): one green band. Text centred beside a wide panoramic
 * photo (bleeding right), then the café menu bars as light cards in the band.
 */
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
        <Menu />
      </div>
    </section>
  );
}
