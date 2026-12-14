"use client";

import { Button } from "./button";
import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images, type ImageSlot } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";
import { Ticker } from "./ticker";
import { telHref } from "./site";

/** All four tiles are arched ("four rooms" as four doorways). */
const TILES: { cls: string; href: string; label: MessageKey; image: ImageSlot; pad?: number }[] = [
  { cls: "t-salon", href: "#salon", label: "landing.svc.salon", image: images.heroSalon },
  { cls: "t-kids", href: "#care", label: "landing.svc.kids", image: images.heroKids },
  { cls: "t-shop", href: "#shop", label: "landing.svc.shop", image: images.heroShop },
  { cls: "t-cafe", href: "#cafe", label: "landing.svc.cafe", image: images.heroCafe },
];

/** Hero "four rooms": text on the left, a collage of the four spaces on the right. Includes the ticker. */
export function Hero() {
  const t = useT();
  const phone = t("landing.c.phone");
  return (
    <section className="hero hC" aria-labelledby="h-hero">
      <div className="wrap g12 hC-g">
        <div className="hC-txt">
          <p className="lbl">
            <Bloom />
            <span>{t("landing.hero.badge")}</span>
          </p>
          <h1 className="d h1" id="h-hero">
            <span className="l1">{t("landing.hero.t1")}</span>{" "}
            <span className="mark">{t("landing.hero.mark")}</span> {t("landing.hero.t2")}
          </h1>
          <p className="lead">{t("landing.hero.sub")}</p>
          <div className="cta-row">
            <Button variant="main" arrow="forward" href="/book">
              {t("landing.hero.book")}
            </Button>
            <Button variant="secondary" href={telHref(phone)}>
              {phone}
            </Button>
          </div>
          <p className="cap">
            <span className="it">{t("landing.sticker.slots")}</span>
            <Bloom />
            <span className="it">{t("landing.sticker.nanny")}</span>
          </p>
        </div>
        <div className="hC-col">
          <div className="hC-bg" />
          <div className="hC-grid">
            {TILES.map((tile) => (
              <a key={tile.cls} className={`tile ${tile.cls}`} href={tile.href}>
                <Picture
                  image={tile.image}
                  arch
                  pad={tile.pad}
                  sizes="(max-width: 760px) 44vw, (max-width: 1099px) 25vw, 220px"
                  priority
                />
                <span className="tag">
                  <span className="it">{t(tile.label)}</span>
                </span>
              </a>
            ))}
          </div>
        </div>
      </div>
      <Ticker />
    </section>
  );
}
