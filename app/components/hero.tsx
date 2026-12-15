"use client";

import { Button } from "./button";
import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images, type ImageSlot } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Picture } from "./picture";
import { Ticker } from "./ticker";
import { telHref } from "./site";

/**
 * Hero collage (owner, Dec 15): only the first photo is arched, the other three
 * are plain rectangles, as in the original design. No visible labels; each tile
 * links to the section its photo shows, with that name as its accessible label.
 */
const TILES: { cls: string; href: string; label: MessageKey; image: ImageSlot; arch?: boolean }[] = [
  { cls: "t-salon", href: "#salon", label: "landing.svc.salon", image: images.hero1, arch: true },
  { cls: "t-kids", href: "#care", label: "landing.svc.kids", image: images.hero2 },
  { cls: "t-shop", href: "#salon", label: "landing.svc.salon", image: images.hero3 },
  { cls: "t-cafe", href: "#salon", label: "landing.svc.salon", image: images.hero4 },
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
              <a key={tile.cls} className={`tile ${tile.cls}`} href={tile.href} aria-label={t(tile.label)}>
                <Picture
                  image={tile.image}
                  arch={tile.arch}
                  sizes="(max-width: 760px) 44vw, (max-width: 1099px) 25vw, 220px"
                  priority
                />
              </a>
            ))}
          </div>
        </div>
      </div>
      <Ticker />
    </section>
  );
}
