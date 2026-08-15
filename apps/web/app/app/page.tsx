import { getLocale } from "../../lib/i18n/server";
import { HomeDashboard } from "./home-dashboard";

/**
 * Mother home — /app, the screen after login (Specs v2 · HOME · SLOTS).
 *
 * Replaces the four-link hub with the real dashboard: children first, then
 * next-booking + quick-book + bar, then past visits, with the live visit card
 * inserted above the children row whenever a visit is open.
 *
 * The dashboard reads the mother's own data client-side through authzFetch, so
 * the page itself only resolves the locale and hands it down.
 */
export default function AppHomePage() {
  return <HomeDashboard locale={getLocale()} />;
}
