"use client";

import { LOCALES, type Locale } from "../../lib/i18n";
import { useLocale, useSetLocale } from "../../lib/i18n/locale-context";

/**
 * Landing-nav language switch — styled to match the design's LangSwitch pill,
 * but wired to OUR locale mechanism (useLocale / useSetLocale → cookie + refresh),
 * not the design's demo state. Selecting an option reloads the whole app in that
 * language and remembers the choice.
 *
 * Endonyms shown in each language's own script (EN / ქარ), matching the design.
 */
const LABELS: Record<Locale, string> = { en: "EN", ka: "ქარ" };
const FULL_NAMES: Record<Locale, string> = { en: "English", ka: "ქართული" };

export function LandingLangSwitch() {
  const locale = useLocale();
  const setLocale = useSetLocale();

  return (
    <div
      role="group"
      aria-label="ენა / Language"
      style={{
        display: "inline-flex",
        background: "#fff",
        borderRadius: 999,
        padding: 3,
        gap: 2,
        boxShadow: "var(--shadow-soft)",
        border: "1px solid var(--line)",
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
            className="f-display"
            style={{
              border: "none",
              background: active ? "var(--green)" : "transparent",
              color: active ? "#fff" : "var(--ink-soft)",
              borderRadius: 999,
              padding: "7px 12px",
              minWidth: 46,
              textAlign: "center",
              fontWeight: 700,
              fontSize: 13,
              lineHeight: 1.2,
              cursor: active ? "default" : "pointer",
              transition: "color .15s, background .15s",
            }}
          >
            {LABELS[option]}
          </button>
        );
      })}
    </div>
  );
}

export default LandingLangSwitch;
