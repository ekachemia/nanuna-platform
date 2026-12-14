"use client";

import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { images } from "../../lib/home-images";
import { Arrow } from "./icons";
import { Picture } from "./picture";

const TREATMENTS: [MessageKey, MessageKey][] = [
  ["landing.salon.t1.n", "landing.salon.t1.d"],
  ["landing.salon.t2.n", "landing.salon.t2.d"],
  ["landing.salon.t3.n", "landing.salon.t3.d"],
  ["landing.salon.t4.n", "landing.salon.t4.d"],
];

/** Salon: mushroom band with the heading; the photo hangs below it; body + treatments on ivory. */
export function Salon() {
  const t = useT();
  return (
    <section className="salon" id="salon" aria-labelledby="h-salon">
      <div className="salon-band">
        <div className="wrap g12 salon-g">
          <figure className="salon-fig">
            <Picture image={images.salon} ratio="5 / 6" sizes="(max-width: 1099px) 92vw, 45vw" />
            <span className="mm it">{t("landing.salon.sticker")}</span>
          </figure>
          <div className="salon-head">
            <p className="it ey-it on-c">{t("landing.salon.eyebrow")}</p>
            <h2 className="d h2 on-c" id="h-salon">
              {t("landing.salon.title")}
            </h2>
          </div>
        </div>
      </div>
      <div className="salon-body">
        <div className="wrap g12">
          <div className="salon-col">
            <p className="body">{t("landing.salon.body")}</p>
            <dl className="treat">
              {TREATMENTS.map(([name, desc]) => (
                <div key={name} className="rv">
                  <dt className="d">{t(name)}</dt>
                  <dd>{t(desc)}</dd>
                </div>
              ))}
            </dl>
            <div>
              <Link className="btn" href="/book">
                {t("landing.nav.join")}
                <Arrow />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
