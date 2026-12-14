"use client";

import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";
import { images } from "../../lib/home-images";
import { Arrow } from "./icons";
import { Picture } from "./picture";
import { telHref } from "./site";

/**
 * /book: still the temporary "call us" page until the MySalon booking flow is
 * built. Same text and behaviour as before; new look.
 */
export function Booking() {
  const t = useT();
  const phone = t("landing.c.phone");
  return (
    <main id="top" className="bk">
      <div className="wrap g12 bk-g">
        <figure className="bk-fig">
          <Picture image={images.booking} ratio="4 / 5" arch sizes="(max-width: 760px) 92vw, 40vw" priority />
        </figure>
        <div className="bk-txt">
          <h1 className="d bk-t">{t("book.soon.title")}</h1>
          <p className="body">{t("book.soon.body")}</p>
          <a className="bk-ph" href={telHref(phone)}>
            {phone}
          </a>
          <Link className="back" href="/">
            <Arrow />
            <span>{t("book.soon.back")}</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
