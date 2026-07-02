import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from "./index";

export { LOCALE_COOKIE };

/**
 * Resolve the active locale for a Server Component / route.
 *
 * Reads the `nanuna_locale` cookie via next/headers `cookies()`, validates it
 * with the shared `isLocale` guard, and falls back to DEFAULT_LOCALE ('ka',
 * Georgian — the primary locale) when the cookie is missing or holds garbage.
 *
 * server-only: this module imports next/headers and must never be pulled into a
 * Client Component bundle. The client seeds its state from the value the root
 * layout passes down as `initialLocale`.
 */
export function getLocale(): Locale {
  const value = cookies().get(LOCALE_COOKIE)?.value;
  return value && isLocale(value) ? value : DEFAULT_LOCALE;
}
