import Link from "next/link";
import { LanguageSwitcher } from "./language-switcher";

/**
 * Slim global top bar: brand logo (left) + language switcher (right).
 *
 * A Server Component that renders the client-only <LanguageSwitcher/>. Kept
 * deliberately minimal and unobtrusive so it works as global chrome above every
 * screen without competing with page content. Coral Crush tokens only.
 *
 * The logo (public/logo.jpeg — the round "NANUNA · ნანუნა · a salon made for
 * mamas" badge) is the brand mark and already contains the wordmark, so no text
 * wordmark is rendered alongside it. The badge's peach field is on-brand
 * (Coral Crush) and is cropped to a circle so it sits cleanly on the surface.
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
        aria-label="Nanuna — a salon made for mamas"
        style={{
          display: "inline-flex",
          alignItems: "center",
          textDecoration: "none",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo.jpeg"
          alt="Nanuna — a salon made for mamas"
          width={44}
          height={44}
          style={{
            width: 44,
            height: 44,
            borderRadius: "50%",
            objectFit: "cover",
            display: "block",
          }}
        />
      </Link>
      <LanguageSwitcher />
    </header>
  );
}

export default AppHeader;
