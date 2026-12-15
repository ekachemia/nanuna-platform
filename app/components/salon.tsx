"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { Bloom } from "./icons";
import { Button } from "./button";
import { Picture } from "./picture";
import { images } from "../../lib/home-images";

const TREATMENTS: [MessageKey, MessageKey][] = [
  ["landing.salon.t1.n", "landing.salon.t1.d"],
  ["landing.salon.t2.n", "landing.salon.t2.d"],
  ["landing.salon.t3.n", "landing.salon.t3.d"],
  ["landing.salon.t4.n", "landing.salon.t4.d"],
];

/**
 * Salon (owner, Dec 15): hero-style. Text on the left (heading, paragraph,
 * treatments, Book button); on the right a mushroom block bleeding to the page
 * edge with the arched pedicure-lounge photo in it.
 */
export function Salon() {
  const t = useT();
  return (
    <section className="sx" id="salon" aria-labelledby="h-salon">
      <div className="wrap g12">
        <div className="sx-txt">
          <p className="lbl">
            <Bloom />
            <span>{t("landing.salon.eyebrow")}</span>
          </p>
          <h2 className="d h2" id="h-salon">
            {t("landing.salon.title")}
          </h2>
          <p className="body">{t("landing.salon.body")}</p>
          <dl className="treat">
            {TREATMENTS.map(([name, desc]) => (
              <div key={name}>
                <dt className="d">{t(name)}</dt>
                <dd>{t(desc)}</dd>
              </div>
            ))}
          </dl>
          <div>
            <Button variant="main" arrow="forward" href="/book">
              {t("landing.nav.join")}
            </Button>
          </div>
        </div>
        <div className="sx-vis">
          <div className="sx-bg" />
          <figure className="sx-fig">
            <Picture image={images.salon} ratio="4 / 5" arch sizes="(max-width: 760px) 70vw, (max-width: 1099px) 50vw, 420px" />
          </figure>
        </div>
      </div>
    </section>
  );
}
