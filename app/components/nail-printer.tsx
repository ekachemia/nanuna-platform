"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images } from "../../lib/home-images";
import { Bloom } from "./icons";
import { Button } from "./button";
import { Picture } from "./picture";

const POINTS: MessageKey[] = [
  "landing.printer.p1",
  "landing.printer.p2",
  "landing.printer.p3",
  "landing.printer.p4",
  "landing.printer.p5",
];

/**
 * Nail printer (owner, Dec 22). Same layout as "What we offer" (offer-* classes):
 * photo on the left spanning the whole section, heading in the mushroom band,
 * then the text, five points, closing line and a Book button beside the photo.
 */
export function NailPrinter() {
  const t = useT();
  return (
    <section className="offer printer" id="printer" aria-labelledby="h-printer">
      <div className="wrap g12 offer-g">
        <figure className="offer-fig">
          <Picture image={images.printer} pad={24} sizes="(max-width: 1099px) 92vw, 45vw" />
        </figure>
        <div className="offer-head">
          <p className="it ey-it on-c">{t("landing.printer.eyebrow")}</p>
          <h2 className="d h2 on-c" id="h-printer">
            {t("landing.printer.title")}
          </h2>
        </div>
        <div className="printer-body">
          <p className="body">{t("landing.printer.body")}</p>
          <ul className="printer-points">
            {POINTS.map((key) => (
              <li key={key}>
                <Bloom />
                <span>{t(key)}</span>
              </li>
            ))}
          </ul>
          <p className="printer-closing">{t("landing.printer.closing")}</p>
          <div>
            <Button variant="main" arrow="forward" href="/book">
              {t("landing.nav.join")}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
