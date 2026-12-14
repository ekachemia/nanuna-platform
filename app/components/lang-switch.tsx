"use client";

import { LOCALES, type Locale } from "../../lib/i18n";
import { useLocale, useSetLocale } from "../../lib/i18n/locale-context";

/**
 * ქარ / EN switch. Uses the existing locale mechanism (nanuna_locale cookie +
 * refresh), unchanged; only the look is new.
 */
const LABELS: Record<Locale, string> = { ka: "ქარ", en: "EN" };
const FULL_NAMES: Record<Locale, string> = { ka: "ქართული", en: "English" };

export function LangSwitch() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  return (
    <div className="lg" role="group" aria-label="ენა / Language">
      {LOCALES.map((option) => {
        const active = option === locale;
        return (
          <button
            key={option}
            type="button"
            lang={option}
            className={active ? "on" : ""}
            aria-pressed={active}
            aria-label={FULL_NAMES[option]}
            onClick={() => {
              if (!active) setLocale(option);
            }}
          >
            {LABELS[option]}
          </button>
        );
      })}
    </div>
  );
}
