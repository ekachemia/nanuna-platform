import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { getLocale } from "../lib/i18n/server";
import { LocaleProvider } from "../lib/i18n/locale-context";
import { AppHeader } from "../components/app-header";

export const metadata: Metadata = {
  title: "Nanuna",
  description:
    "Beauty & wellness with built-in childcare — for mothers in Tbilisi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // Active locale is resolved from the nanuna_locale cookie (default 'ka',
  // Georgian). It sets <html lang> and seeds the client LocaleProvider so
  // Client Components render in the same locale on first paint. The language
  // switcher (in AppHeader) flips the cookie + refreshes to change it.
  const locale = getLocale();

  return (
    <html lang={locale}>
      <body>
        <LocaleProvider initialLocale={locale}>
          <AppHeader />
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
