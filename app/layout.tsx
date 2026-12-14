import type { Metadata } from "next";
import type { ReactNode } from "react";
// Display: Newsreader (variable, with optical sizes + italic) / Noto Serif Georgian.
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/newsreader/opsz-italic.css";
import "@fontsource/noto-serif-georgian/400.css";
import "@fontsource/noto-serif-georgian/500.css";
// Text / UI: Instrument Sans (variable) / Noto Sans Georgian.
import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource/noto-sans-georgian/400.css";
import "@fontsource/noto-sans-georgian/500.css";
import "@fontsource/noto-sans-georgian/600.css";
import "@fontsource/noto-sans-georgian/700.css";
import "./globals.css";
import { getLocale } from "../lib/i18n/server";
import { LocaleProvider } from "../lib/i18n/locale-context";

/**
 * Web fonts are self-hosted from npm (@fontsource/*), so the build never has to
 * download anything from Google. The family names are used in the --f-d / --f-t
 * font stacks in globals.css; each file only downloads for the characters
 * (Latin or Georgian) a page actually uses.
 */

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
      <body>
        <LocaleProvider initialLocale={locale}>
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
