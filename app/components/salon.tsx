"use client";

import { useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { Bloom } from "./icons";
import { Button } from "./button";

const TREATMENTS: [MessageKey, MessageKey][] = [
  ["landing.salon.t1.n", "landing.salon.t1.d"],
  ["landing.salon.t2.n", "landing.salon.t2.d"],
  ["landing.salon.t3.n", "landing.salon.t3.d"],
  ["landing.salon.t4.n", "landing.salon.t4.d"],
];

/**
 * Salon (owner, Dec 15): simple two-column layout, no photo. Heading on the
 * left (sticky on desktop, like the old "What we offer"); paragraph,
 * treatments and the Book button on the right.
 */
export function Salon() {
  const t = useT();
  return (
    <section className="idx salon-simple" id="salon" aria-labelledby="h-salon">
      <div className="wrap g12">
        <div className="idx-head">
          <p className="lbl">
            <Bloom />
            <span>{t("landing.salon.eyebrow")}</span>
          </p>
          <h2 className="d h2" id="h-salon">
            {t("landing.salon.title")}
          </h2>
        </div>
        <div className="salon-simple-col">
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
      </div>
    </section>
  );
}
