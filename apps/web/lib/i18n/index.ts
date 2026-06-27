/**
 * Minimal i18n util for the Nanuna web app (Georgian + English).
 *
 * Deliberately tiny — a typed `t(locale, key)` lookup over the static catalog in
 * ./messages, plus locale resolution. Full ICU/plural/interpolation and locale
 * routing arrive with the dedicated localization work (CLAUDE.md Stack); this is
 * the established baseline so no component hardcodes user-visible strings.
 */
import {
  DEFAULT_LOCALE,
  LOCALES,
  messages,
  type Locale,
  type MessageKey,
} from './messages';

export { LOCALES, DEFAULT_LOCALE, type Locale, type MessageKey };

/** Type guard for a supported locale. */
export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/**
 * Translate a key for a locale. Falls back to DEFAULT_LOCALE (ka) when the
 * requested locale lacks the key — the catalog is `satisfies` so this only
 * triggers if locales ever diverge.
 */
export function t(locale: Locale, key: MessageKey): string {
  return messages[locale][key] ?? messages[DEFAULT_LOCALE][key];
}

/**
 * Resolve the active locale from a BCP-47-ish hint (e.g. navigator.language or
 * an Accept-Language head). Defaults to Georgian when no supported match.
 */
export function resolveLocale(hint: string | null | undefined): Locale {
  if (!hint) return DEFAULT_LOCALE;
  const primary = hint.split(',')[0]?.trim().split('-')[0]?.toLowerCase() ?? '';
  return isLocale(primary) ? primary : DEFAULT_LOCALE;
}
