"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  t,
  type Locale,
  type MessageKey,
} from "./index";

/**
 * Client-side locale context for the Nanuna web app.
 *
 * The active locale is resolved on the server (lib/i18n/server.ts `getLocale()`
 * reads the `nanuna_locale` cookie) and handed to this provider as
 * `initialLocale` from the root layout. The provider seeds React state from it
 * so Client Components render in the same locale as the surrounding Server
 * Components on first paint.
 *
 * `setLocale` does three things so the whole app switches language coherently:
 *   1. writes the `nanuna_locale` cookie (so the next server render — and future
 *      visits — resolve the new locale),
 *   2. calls `router.refresh()` so Server Components re-render in the new locale,
 *   3. updates context state so Client Components update immediately.
 */
interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

/** Cookie lifetime: ~1 year, so a returning visitor keeps their choice. */
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function writeLocaleCookie(locale: Locale): void {
  // Guard for non-browser environments (SSR / tests without a document).
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
}

export function LocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const router = useRouter();

  const setLocale = useCallback(
    (next: Locale) => {
      writeLocaleCookie(next);
      setLocaleState(next);
      // Re-render Server Components (which read the cookie via getLocale()).
      router.refresh();
    },
    [router],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, setLocale }),
    [locale, setLocale],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

function useLocaleContext(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error("useLocale/useT must be used within a <LocaleProvider>");
  }
  return ctx;
}

/** The active locale for Client Components. */
export function useLocale(): Locale {
  return useLocaleContext().locale;
}

/** Imperatively switch locale (cookie + refresh + state). */
export function useSetLocale(): (next: Locale) => void {
  return useLocaleContext().setLocale;
}

/**
 * A translator bound to the active locale: `useT()(key)` === `t(locale, key)`
 * from the shared catalog. This is the hook Client Components call instead of
 * the hardcoded `t("en", key)` sweep target (PR B).
 */
export function useT(): (key: MessageKey) => string {
  const { locale } = useLocaleContext();
  return useCallback((key: MessageKey) => t(locale, key), [locale]);
}

export { DEFAULT_LOCALE };
