"use client";

import { useT } from "../../lib/i18n/locale-context";

/**
 * Reviews band: two placeholder lines until real reviews exist.
 * Not shown on the page for now (owner, Dec 22); add <Reviews /> back in
 * app/page.tsx once there are real reviews.
 */
export function Reviews() {
  const t = useT();
  return (
    <section className="tst" aria-label={t("landing.tst.1.n")}>
      <div className="wrap">
        <ul className="tst-l">
          {(["1", "2"] as const).map((n) => (
            <li key={n} className="tst-i">
              <p className="it tst-q">{t(`landing.tst.${n}.q`)}</p>
              <p className="lbl">{t(`landing.tst.${n}.n`)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
