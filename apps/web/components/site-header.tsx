"use client";

import { usePathname } from "next/navigation";
import { AppHeader } from "./app-header";

/**
 * Routes that carry their own top bar and must NOT also get the global one.
 * The landing has its own nav; the auth screens use <AuthShell>, whose spec
 * calls for a logo-only header above the split with no nav at all.
 */
const OWN_HEADER = ["/", "/login", "/signup", "/forgot", "/verify"];

/**
 * Renders the global {@link AppHeader} on every route EXCEPT those that supply
 * their own top bar (see OWN_HEADER). Rendering it there too would stack two
 * headers. This is a thin client wrapper — the header itself stays as-is for
 * the app / console / staff screens.
 */
export function SiteHeader() {
  const pathname = usePathname();
  if (OWN_HEADER.includes(pathname) || pathname.startsWith("/reset/")) return null;
  // The mother app carries the logo in its sidebar and the language switch in
  // its own topbar, so the global header would duplicate both.
  if (pathname === "/app" || pathname.startsWith("/app/")) return null;
  return <AppHeader />;
}

export default SiteHeader;
