// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageSwitcher } from "../../components/language-switcher";
import { LocaleProvider } from "../../lib/i18n/locale-context";

/**
 * Language switcher (components/language-switcher.tsx): selecting the other
 * option toggles the locale, writes the nanuna_locale cookie, and calls
 * router.refresh(). next/navigation is mocked to observe refresh.
 */
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

afterEach(() => {
  cleanup();
  refresh.mockClear();
  document.cookie = "nanuna_locale=; path=/; max-age=0";
});

function renderSwitcher(initial: "ka" | "en") {
  return render(
    <LocaleProvider initialLocale={initial}>
      <LanguageSwitcher />
    </LocaleProvider>,
  );
}

describe("LanguageSwitcher", () => {
  it("renders both language options with accessible names", () => {
    renderSwitcher("ka");
    expect(screen.getByRole("button", { name: "ქართული" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "English" })).toBeTruthy();
  });

  it("marks the active locale with aria-pressed (ka default)", () => {
    renderSwitcher("ka");
    expect(
      screen.getByRole("button", { name: "ქართული" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("switching to English writes the cookie, refreshes, and flips aria-pressed", () => {
    renderSwitcher("ka");
    fireEvent.click(screen.getByRole("button", { name: "English" }));

    expect(document.cookie).toContain("nanuna_locale=en");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "ქართული" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("switching back to Georgian writes ka and refreshes again", () => {
    renderSwitcher("en");
    fireEvent.click(screen.getByRole("button", { name: "ქართული" }));

    expect(document.cookie).toContain("nanuna_locale=ka");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("clicking the already-active option is a no-op (no cookie churn, no refresh)", () => {
    renderSwitcher("ka");
    fireEvent.click(screen.getByRole("button", { name: "ქართული" }));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("uses design tokens for the active fill (no raw hex)", () => {
    renderSwitcher("ka");
    const active = screen.getByRole("button", { name: "ქართული" });
    expect(active.getAttribute("style")).toContain("var(--color-primary)");
  });
});
