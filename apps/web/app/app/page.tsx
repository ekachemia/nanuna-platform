import Link from "next/link";
import { getLocale } from "../../lib/i18n/server";
import { t } from "../../lib/i18n";

/**
 * Mother home — /app landing after login/verification (was a redirect to
 * /app/bookings). A simple hub linking to the mother's primary surfaces so a
 * signed-in mother has a real starting point. Server component; copy via server
 * i18n (t(getLocale(), key)); Coral Crush tokens only; a real list + links (a11y).
 */
export default function AppHomePage() {
  const locale = getLocale();
  const actions: { href: string; title: string; desc: string; primary?: boolean }[] = [
    {
      href: "/app/book",
      title: t(locale, "home.book.title"),
      desc: t(locale, "home.book.desc"),
      primary: true,
    },
    {
      href: "/app/bookings",
      title: t(locale, "home.bookings.title"),
      desc: t(locale, "home.bookings.desc"),
    },
    {
      href: "/app/children",
      title: t(locale, "home.children.title"),
      desc: t(locale, "home.children.desc"),
    },
    {
      href: "/app/tab",
      title: t(locale, "home.tab.title"),
      desc: t(locale, "home.tab.desc"),
    },
  ];

  return (
    <main
      style={{
        maxWidth: 760,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <header style={{ marginBottom: "var(--space-32)" }}>
        <h1
          style={{
            fontSize: "var(--space-32)",
            color: "var(--color-ink)",
            marginBottom: "var(--space-8)",
          }}
        >
          {t(locale, "home.title")}
        </h1>
        <p style={{ color: "var(--color-body)", fontSize: "var(--space-16)" }}>
          {t(locale, "home.subtitle")}
        </p>
      </header>

      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "grid",
          gap: "var(--space-16)",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
        }}
      >
        {actions.map((a) => (
          <li key={a.href} style={{ display: "flex" }}>
            <Link
              href={a.href}
              className="card"
              style={{
                textDecoration: "none",
                color: "inherit",
                display: "flex",
                flexDirection: "column",
                gap: "var(--space-8)",
                width: "100%",
                borderTop: a.primary ? "3px solid var(--color-accent)" : undefined,
              }}
            >
              <span
                style={{
                  fontSize: "var(--space-24)",
                  fontWeight: 600,
                  color: "var(--color-ink)",
                }}
              >
                {a.title}
              </span>
              <span style={{ color: "var(--color-body)", flexGrow: 1 }}>{a.desc}</span>
              <span
                aria-hidden="true"
                style={{
                  marginTop: "var(--space-8)",
                  color: "var(--color-accent)",
                  fontWeight: 700,
                }}
              >
                {t(locale, "home.open")} →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
