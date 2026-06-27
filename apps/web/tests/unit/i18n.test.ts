import { describe, expect, it } from "vitest";
import { LOCALES, resolveLocale, t } from "../../lib/i18n";
import { messages, type MessageKey } from "../../lib/i18n/messages";

describe("i18n catalog (Georgian + English)", () => {
  it("ships both locales", () => {
    expect([...LOCALES].sort()).toEqual(["en", "ka"]);
  });

  it("has identical keys in every locale (no missing translation)", () => {
    const kaKeys = Object.keys(messages.ka).sort();
    const enKeys = Object.keys(messages.en).sort();
    expect(enKeys).toEqual(kaKeys);
  });

  it("has no empty strings in either locale", () => {
    for (const locale of LOCALES) {
      for (const value of Object.values(messages[locale])) {
        expect(value.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("translates a key per locale", () => {
    expect(t("en", "forbidden.primary")).toBe("Back to home");
    expect(t("ka", "forbidden.primary")).toBe("მთავარ გვერდზე");
  });

  it("keeps Forbidden copy neutral — no resource/owner/id hints (EDGE-1)", () => {
    const leaky = /mother_?id|child|owner|visit|wallet|exist/i;
    for (const locale of LOCALES) {
      const key: MessageKey = "forbidden.body";
      expect(t(locale, key)).not.toMatch(leaky);
    }
  });

  it("resolves locale from a hint, defaulting to Georgian", () => {
    expect(resolveLocale("en-US,en;q=0.9")).toBe("en");
    expect(resolveLocale("ka-GE")).toBe("ka");
    expect(resolveLocale("fr-FR")).toBe("ka");
    expect(resolveLocale(null)).toBe("ka");
  });
});
