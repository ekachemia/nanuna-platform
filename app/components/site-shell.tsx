"use client";

import type { ReactNode } from "react";
import { useLocale } from "../../lib/i18n/locale-context";
import { Header } from "./header";
import { Footer } from "./footer";

/**
 * Page frame shared by "/" and "/book": the .nn root (design tokens, container
 * queries, Georgian vs Latin type via the locale class), header and footer.
 */
export function SiteShell({ onHome, children }: { onHome: boolean; children: ReactNode }) {
  const locale = useLocale();
  return (
    <div className={`nn ${locale}`} lang={locale}>
      <Header onHome={onHome} />
      {children}
      <Footer onHome={onHome} />
    </div>
  );
}
