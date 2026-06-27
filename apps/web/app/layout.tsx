import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nanuna",
  description:
    "Beauty & wellness with built-in childcare — for mothers in Tbilisi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // lang="ka": Georgian is the primary locale. An English (en) toggle is planned —
  // i18n routing lands with the localization work (CLAUDE.md Stack: Georgian + English).
  return (
    <html lang="ka">
      <body>{children}</body>
    </html>
  );
}
