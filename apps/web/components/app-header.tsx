import Link from "next/link";
import { LanguageSwitcher } from "./language-switcher";

/**
 * Slim global top bar: brand wordmark (left) + language switcher (right).
 *
 * A Server Component that renders the client-only <LanguageSwitcher/>. Kept
 * deliberately minimal and unobtrusive so it works as global chrome above every
 * screen without competing with page content. Coral Crush tokens only.
 *
 * The wordmark is a fixed bilingual mark ("Nanuna · ნანუნა"), not translatable
 * copy, so it needs no locale wiring of its own.
 */
export function AppHeader() {
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "var(--space-16)",
        flexWrap: "wrap",
        padding: "var(--space-12) var(--space-24)",
        backgroundColor: "var(--color-surface)",
        borderBottom: "1px solid var(--color-border)",
      }}
    >
      <Link
        href="/"
        aria-label="Nanuna"
        style={{
          fontFamily: "var(--font-display)",
          fontSize: 18,
          fontWeight: 700,
          color: "var(--color-primary)",
          textDecoration: "none",
        }}
      >
        Nanuna <span aria-hidden="true">·</span>{" "}
        <span lang="ka">ნანუნა</span>
      </Link>
      <LanguageSwitcher />
    </header>
  );
}

export default AppHeader;
