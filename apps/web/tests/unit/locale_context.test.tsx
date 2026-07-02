// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, act } from "@testing-library/react";
import {
  LocaleProvider,
  useLocale,
  useT,
  useSetLocale,
} from "../../lib/i18n/locale-context";
import { t } from "../../lib/i18n";

/**
 * Client locale context (lib/i18n/locale-context.tsx): useLocale/useT reflect
 * the provider's locale, and setLocale flips it live. next/navigation is mocked
 * so router.refresh() is observable without a Next runtime.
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

function Probe() {
  const locale = useLocale();
  const tr = useT();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="translation">{tr("forbidden.primary")}</span>
    </div>
  );
}

describe("LocaleProvider / useLocale / useT", () => {
  it("useLocale reflects initialLocale (ka)", () => {
    render(
      <LocaleProvider initialLocale="ka">
        <Probe />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("locale").textContent).toBe("ka");
  });

  it("useT translates for the provider's locale (ka)", () => {
    render(
      <LocaleProvider initialLocale="ka">
        <Probe />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("translation").textContent).toBe(
      t("ka", "forbidden.primary"),
    );
  });

  it("useT translates for the provider's locale (en)", () => {
    render(
      <LocaleProvider initialLocale="en">
        <Probe />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("translation").textContent).toBe(
      t("en", "forbidden.primary"),
    );
    expect(screen.getByTestId("translation").textContent).toBe("Back to home");
  });

  it("setLocale updates useLocale + useT live and refreshes server components", () => {
    let setLocale!: (next: "ka" | "en") => void;
    function Harness() {
      setLocale = useSetLocale();
      return <Probe />;
    }
    render(
      <LocaleProvider initialLocale="ka">
        <Harness />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("locale").textContent).toBe("ka");

    act(() => setLocale("en"));

    expect(screen.getByTestId("locale").textContent).toBe("en");
    expect(screen.getByTestId("translation").textContent).toBe("Back to home");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.cookie).toContain("nanuna_locale=en");
  });

  it("throws if the hooks are used outside a provider", () => {
    // Silence the expected React error boundary console output.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/LocaleProvider/);
    spy.mockRestore();
  });
});
