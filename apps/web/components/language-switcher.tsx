"use client";

import { LOCALES, type Locale } from "../lib/i18n";
import { useLocale, useSetLocale } from "../lib/i18n/locale-context";

/**
 * Language switch control — a two-option segmented toggle (ქართ | ENG).
 *
 * Product intent (task): a language switch button that loads the whole app in
 * Georgian or English and remembers the choice. Selecting an option calls
 * `setLocale`, which writes the `nanuna_locale` cookie, refreshes Server
 * Components, and updates client state — so every screen re-renders in the
 * chosen locale.
 *
 * Accessibility (WCAG AA):
 *  - `role="group"` with a bilingual `aria-label` names the control.
 *  - Each option is a real <button> (keyboard-focusable, Enter/Space activate).
 *  - `aria-pressed` marks the active option for assistive tech.
 *  - Focus ring comes from the global :focus-visible token (globals.css).
 *  - Labels are language endonyms (each shown in its own script), so they read
 *    correctly regardless of the current UI locale.
 *
 * Styling uses Coral Crush design tokens only (var(--…)); no raw hex.
 */

/** Short endonym shown on each option (its own language's script). */
const LABELS: Record<Locale, string> = {
  ka: "ქართ",
  en: "ENG",
};

/** Full endonym for the accessible name of each option. */
const FULL_NAMES: Record<Locale, string> = {
  ka: "ქართული",
  en: "English",
};

export function LanguageSwitcher() {
  const locale = useLocale();
  const setLocale = useSetLocale();

  return (
    <div
      role="group"
      aria-label="ენა / Language"
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "var(--space-4)",
        gap: "var(--space-4)",
        backgroundColor: "var(--color-primary-tint)",
        border: "1px solid var(--color-border)",
        borderRadius: "var(--radius-pill)",
      }}
    >
      {LOCALES.map((option) => {
        const active = option === locale;
        return (
          <button
            key={option}
            type="button"
            lang={option}
            aria-pressed={active}
            aria-label={FULL_NAMES[option]}
            onClick={() => {
              if (!active) setLocale(option);
            }}
            style={{
              appearance: "none",
              cursor: active ? "default" : "pointer",
              padding: "var(--space-4) var(--space-12)",
              fontFamily: "var(--font-body)",
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1.2,
              borderRadius: "var(--radius-pill)",
              border: "none",
              backgroundColor: active ? "var(--color-primary)" : "transparent",
              color: active ? "var(--color-surface)" : "var(--color-primary)",
              transition: "background-color 0.15s ease, color 0.15s ease",
            }}
          >
            {LABELS[option]}
          </button>
        );
      })}
    </div>
  );
}

export default LanguageSwitcher;
