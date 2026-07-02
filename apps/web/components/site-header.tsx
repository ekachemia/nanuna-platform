"use client";

import { usePathname } from "next/navigation";
import { AppHeader } from "./app-header";

/**
 * Renders the global {@link AppHeader} on every route EXCEPT the landing page
 * ("/"). The landing carries its own nav (logo + language switch) in
 * app/(landing) components, so rendering AppHeader there too would double the
 * top bar. This is a thin client wrapper — the header itself stays as-is for
 * the app / console / staff / auth screens.
 */
export function SiteHeader() {
  const pathname = usePathname();
  if (pathname === "/") return null;
  return <AppHeader />;
}

export default SiteHeader;
