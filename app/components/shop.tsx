"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images, type ImageSlot } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";

const CATS: [MessageKey, MessageKey][] = [
  ["landing.shop.p1.n", "landing.shop.p1.m"],
  ["landing.shop.p2.n", "landing.shop.p2.m"],
  ["landing.shop.p3.n", "landing.shop.p3.m"],
];

/** Shop: text + note on the left, square image bleeding right, three categories below. */
export function Shop() {
  const t = useT();
  return (
    <section className="shop" id="shop" aria-labelledby="h-shop">
      <div className="wrap g12">
        <div className="shop-txt">
          <p className="lbl">
            <Bloom />
            <span>{t("landing.shop.eyebrow")}</span>
          </p>
          <h2 className="d h2" id="h-shop">
            {t("landing.shop.title")}
          </h2>
          <p className="body">{t("landing.shop.body")}</p>
          <p className="shop-note it">{t("landing.shop.note")}</p>
        </div>
        <figure className="shop-fig">
          <Picture image={images.shop} ratio="1 / 1" pad={(images.shop as ImageSlot).fit === "contain" ? 40 : undefined} sizes="(max-width: 760px) 92vw, 45vw" />
        </figure>
        <div className="cats">
          {CATS.map(([name, meta], i) => (
            <div key={name} className="cat rv">
              <span className="d cat-no">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="d cat-n">{t(name)}</h3>
              <p className="cat-m">{t(meta)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
