import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { getLocale } from "../lib/i18n/server";
import { LocaleProvider } from "../lib/i18n/locale-context";
import type { Locale } from "../lib/i18n";

/**
 * Web fonts are self-hosted in /public/fonts and declared in globals.css (no
 * download from Google at build time). The fonts each language shows first are
 * preloaded here, so the real fonts arrive with the page instead of swapping in
 * a second later.
 */
const PRELOAD_FONTS: Record<Locale, string[]> = {
  ka: [
    "/fonts/noto-sans-georgian-georgian-400-normal.woff2",
    "/fonts/noto-sans-georgian-georgian-600-normal.woff2",
    "/fonts/noto-serif-georgian-georgian-400-normal.woff2",
    "/fonts/instrument-sans-latin-wght-normal.woff2",
  ],
  en: [
    "/fonts/newsreader-latin-opsz-normal.woff2",
    "/fonts/instrument-sans-latin-wght-normal.woff2",
  ],
};

export const metadata: Metadata = {
  title: "Nanuna",
  description:
    "Beauty & wellness with built-in childcare — for mothers in Tbilisi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // Active locale is resolved from the nanuna_locale cookie (default 'ka',
  // Georgian). It sets <html lang> and seeds the client LocaleProvider so
  // Client Components render in the same locale on first paint. The language
  // switcher (in the site header) flips the cookie + refreshes.
  const locale = getLocale();

  return (
    <html
      lang={locale}
    >
      <head>
        {PRELOAD_FONTS[locale].map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
        ))}
      </head>
      <body>
        <LocaleProvider initialLocale={locale}>
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
