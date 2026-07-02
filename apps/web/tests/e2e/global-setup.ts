import { writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Playwright global setup for the i18n runtime-locale world (PR B).
 *
 * The app's DEFAULT_LOCALE is Georgian ('ka'): with no cookie, the whole UI now
 * renders in Georgian. The e2e specs assert the ENGLISH copy (behaviour-over-
 * snapshot flows written against the English catalog), so we seed the
 * `nanuna_locale=en` cookie for every test via a shared storageState. getLocale()
 * (server) and the LocaleProvider (client) both read this cookie, so the app
 * renders English and the existing assertions stay meaningful.
 *
 * To test the Georgian default explicitly, a spec can clear the cookie with
 * `await context.clearCookies()` before navigating.
 */
export const LOCALE_STORAGE_STATE = join(__dirname, ".auth", "locale-en.json");

export default async function globalSetup(): Promise<void> {
  const state = {
    cookies: [
      {
        name: "nanuna_locale",
        value: "en",
        domain: "localhost",
        path: "/",
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: "Lax" as const,
      },
    ],
    origins: [],
  };
  // ensure the directory exists
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(__dirname, ".auth"), { recursive: true });
  writeFileSync(LOCALE_STORAGE_STATE, JSON.stringify(state, null, 2));
}
