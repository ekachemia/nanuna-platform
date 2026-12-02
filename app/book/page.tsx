"use client";

import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";

/**
 * TEMPORARY placeholder for /book.
 * The real booking page (MySalon integration API) replaces this next.
 * It exists so the landing page's "Book now" buttons never hit a 404.
 */
export default function BookPage() {
  const t = useT();
  const phone = t("landing.c.phone");
  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "96px 22px", textAlign: "center" }}>
      <h1 className="f-display" style={{ fontSize: 32, margin: 0 }}>{t("book.soon.title")}</h1>
      <p style={{ marginTop: 16, fontSize: 17, lineHeight: 1.7 }}>
        {t("book.soon.body")}{" "}
        <a href={`tel:${phone.replace(/\s/g, "")}`} style={{ fontWeight: 700 }}>{phone}</a>
      </p>
      <div style={{ marginTop: 28 }}>
        <Link href="/" className="btn btn-primary">{t("book.soon.back")}</Link>
      </div>
    </main>
  );
}
