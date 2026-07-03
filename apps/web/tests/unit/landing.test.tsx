// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Landing } from "../../app/(landing)/landing";
import { LocaleProvider } from "../../lib/i18n/locale-context";

/**
 * Landing page (app/(landing)/landing.tsx): renders the ported hero + sections,
 * flips all copy when the locale changes, wires the auth CTAs (Get started →
 * /signup, Log in → /login), and keeps the Book CTA a disabled "Coming soon"
 * button (booking not live yet — no navigation).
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

  it("wires auth CTAs to /signup and /login", () => {
    renderLanding("en");
    // "Get started" CTAs (nav + childcare band) navigate to /signup.
    const getStarted = screen.getAllByRole("link", { name: /Get started/i });
    expect(getStarted.length).toBeGreaterThan(0);
    getStarted.forEach((l) => expect(l.getAttribute("href")).toBe("/signup"));
    // "Log in" navigates to /login.
    const login = screen.getAllByRole("link", { name: /Log in/i });
    expect(login.length).toBeGreaterThan(0);
    login.forEach((l) => expect(l.getAttribute("href")).toBe("/login"));
  });

  it("keeps the Book CTA a disabled, non-navigating 'Coming soon' button", () => {
    renderLanding("en");
    const comingSoon = screen.getAllByRole("button", { name: /Coming soon/i });
    expect(comingSoon.length).toBeGreaterThan(0);
    comingSoon.forEach((b) => {
      expect(b.tagName).toBe("BUTTON");
      expect(b.hasAttribute("disabled")).toBe(true);
    });
    // Book must never link to /book.
    for (const a of Array.from(document.querySelectorAll("a"))) {
      expect(a.getAttribute("href")).not.toBe("/book");
    }
  });

  it("has section anchors for the in-page nav", () => {
    renderLanding("en");
    for (const id of ["home", "services", "childcare", "about", "contact"]) {
      expect(document.getElementById(id)).toBeTruthy();
    }
  });
});
