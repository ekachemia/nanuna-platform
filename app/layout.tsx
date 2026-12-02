import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/quicksand/500.css";
import "@fontsource/quicksand/600.css";
import "@fontsource/quicksand/700.css";
import "@fontsource/mulish/400.css";
import "@fontsource/mulish/600.css";
import "@fontsource/mulish/700.css";
import "@fontsource/noto-sans-georgian/400.css";
import "@fontsource/noto-sans-georgian/600.css";
import "@fontsource/noto-sans-georgian/700.css";
import "./globals.css";
import { getLocale } from "../lib/i18n/server";
import { LocaleProvider } from "../lib/i18n/locale-context";

/**
 * Web fonts are self-hosted from npm (@fontsource/*), so the build never has to
 * download anything from Google. Their family names are mapped onto the
 * --font-quicksand / --font-mulish / --font-noto-georgian variables in globals.css.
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
  // switcher (in AppHeader / the landing nav) flips the cookie + refreshes.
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
