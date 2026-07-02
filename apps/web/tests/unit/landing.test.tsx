// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Landing } from "../../app/(landing)/landing";
import { LocaleProvider } from "../../lib/i18n/locale-context";

/**
 * Landing page (app/(landing)/landing.tsx): renders the ported hero + sections,
 * flips all copy when the locale changes, and keeps the auth/booking buttons
 * visual-only (no navigation).
 */
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

// jsdom lacks matchMedia (used by the reduced-motion scroll guard) — stub it.
if (typeof window.matchMedia !== "function") {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  cleanup();
  refresh.mockClear();
  document.cookie = "nanuna_locale=; path=/; max-age=0";
});

function renderLanding(initial: "ka" | "en") {
  return render(
    <LocaleProvider initialLocale={initial}>
      <Landing />
    </LocaleProvider>,
  );
}

describe("Landing", () => {
  it("renders the hero heading (English)", () => {
    renderLanding("en");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Self-care for moms.",
    );
  });

  it("renders the hero heading (Georgian) when locale is ka", () => {
    renderLanding("ka");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "სილამაზის სალონი დედებისთვის",
    );
  });

  it("flips copy when the language switch is used", () => {
    renderLanding("ka");
    // Georgian first
    expect(
      screen.getByRole("heading", { level: 1 }).textContent,
    ).toContain("სილამაზის");
    // Switch to English via the nav's own language control
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(document.cookie).toContain("nanuna_locale=en");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { level: 1 }).textContent,
    ).toContain("Self-care for moms.");
  });

  it("keeps auth/booking CTAs visual-only (type=button, no links)", () => {
    renderLanding("en");
    // "Join us!" and "Book my treat" must be non-navigating buttons.
    const join = screen.getByRole("button", { name: /Join us/i });
    expect(join.getAttribute("type")).toBe("button");
    // At least one "Book my treat" CTA, and it's a button (not an anchor).
    const book = screen.getAllByRole("button", { name: /Book my treat/i });
    expect(book.length).toBeGreaterThan(0);
    book.forEach((b) => expect(b.tagName).toBe("BUTTON"));
    // No link points at /login, /signup, or /book.
    for (const a of Array.from(document.querySelectorAll("a"))) {
      const href = a.getAttribute("href") ?? "";
      expect(["/login", "/signup", "/book"]).not.toContain(href);
    }
  });

  it("has section anchors for the in-page nav", () => {
    renderLanding("en");
    for (const id of ["home", "services", "childcare", "about", "contact"]) {
      expect(document.getElementById(id)).toBeTruthy();
    }
  });
});
