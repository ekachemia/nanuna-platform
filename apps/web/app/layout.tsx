import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Quicksand, Mulish, Noto_Sans_Georgian } from "next/font/google";
import "./globals.css";
import { getLocale } from "../lib/i18n/server";
import { LocaleProvider } from "../lib/i18n/locale-context";
import { SiteHeader } from "../components/site-header";

/**
 * Web fonts (self-hosted by next/font — no runtime CDN request):
 *   - Quicksand → display face (var --font-display), used by the landing wordmark,
 *     headings and pill/sticker labels.
 *   - Mulish → body face (var --font-body).
 *   - Noto Sans Georgian → covers ქართული for both roles; listed as a fallback in
 *     the CSS var stacks (globals.css) so Georgian copy renders in a matching face.
 * The `variable` names map onto the design's --font-display / --font-body tokens.
 */
const quicksand = Quicksand({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-quicksand",
  display: "swap",
});
const mulish = Mulish({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-mulish",
  display: "swap",
});
const notoGeorgian = Noto_Sans_Georgian({
  subsets: ["georgian"],
  weight: ["400", "600", "700"],
  variable: "--font-noto-georgian",
  display: "swap",
});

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
      className={`${quicksand.variable} ${mulish.variable} ${notoGeorgian.variable}`}
    >
      <body>
        <LocaleProvider initialLocale={locale}>
          {/* Global chrome. Hidden on the landing route "/" — the landing has
              its own nav (logo + language switch), so AppHeader would double. */}
          <SiteHeader />
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
