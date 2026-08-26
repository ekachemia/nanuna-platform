// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Landing } from "../../app/(landing)/landing";
import { LocaleProvider } from "../../lib/i18n/locale-context";

/**
 * Landing page (app/(landing)/landing.tsx): renders the layout-spec bands,
 * flips all copy when the locale changes, and wires the auth CTAs.
 *
 * Auth entry is ONE button — "Join us" → /signup. Log in is a plain text link
 * (→ /login), never a competing button; the test below locks that in, since the
 * previous design shipped two rival CTAs and a dead "Coming soon" button.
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
      "სივრცე დედებისთვის",
    );
  });

  it("flips copy when the language switch is used", () => {
    renderLanding("ka");
    // Georgian first
    expect(
      screen.getByRole("heading", { level: 1 }).textContent,
    ).toContain("სივრცე");
    // Switch to English via the nav's own language control
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(document.cookie).toContain("nanuna_locale=en");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { level: 1 }).textContent,
    ).toContain("Self-care for moms.");
  });

  it("offers a single 'Join us' CTA to /signup, with no dead buttons", () => {
    renderLanding("en");
    const join = screen.getAllByRole("link", { name: /Join us/i });
    expect(join.length).toBeGreaterThan(0);
    join.forEach((l) => expect(l.getAttribute("href")).toBe("/signup"));
    // The old design shipped a disabled "Coming soon" hero CTA — never again.
    for (const b of Array.from(document.querySelectorAll("button"))) {
      expect(b.hasAttribute("disabled")).toBe(false);
    }
  });

  it("keeps Log in a text link, not a rival button", () => {
    renderLanding("en");
    const login = screen.getAllByRole("link", { name: /Log in/i });
    expect(login.length).toBeGreaterThan(0);
    login.forEach((l) => {
      expect(l.getAttribute("href")).toBe("/login");
      // btn-primary / btn-ghost would make it compete with Join us.
      expect(l.className).not.toMatch(/\bbtn\b/);
    });
  });

  it("has section anchors for the in-page nav", () => {
    renderLanding("en");
    for (const id of ["home", "services", "salon", "childcare", "bar", "shop", "contact"]) {
      expect(document.getElementById(id)).toBeTruthy();
    }
  });

  it("renders each layout-spec band's heading", () => {
    renderLanding("en");
    for (const heading of [
      /Book your preferred service/i, // salon
      /Enjoy panoramic views of the city/i, // café
      /Special items you’ll fall in love with/i, // shop
    ]) {
      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
    }
  });

  it("shows the café menu as three sections side by side", () => {
    renderLanding("en");
    for (const name of [/Grown-Ups’ Menu/, /Kids’ Menu/, /Sweet Corner/]) {
      expect(screen.getByRole("heading", { level: 3, name })).toBeTruthy();
    }
    // Each menu names real dishes with a description, not placeholder rows.
    expect(screen.getByText("Avocado & Salmon Toast")).toBeTruthy();
    expect(screen.getByText("Kido-Cheese-Pasta")).toBeTruthy();
    expect(screen.getByText("Carrot Cheesecake — No Sugar")).toBeTruthy();
    // The allergen promise sits on the children's card — the one menu the
    // child profile actually filters.
    expect(document.body.textContent).toMatch(/Allergens are filtered/i);
  });

  it("lists treatments without a duration (removed at the client's request)", () => {
    renderLanding("en");
    expect(screen.getByText("Cut & style")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b\d+\s*min\b/i);
  });

  it("does not quote a childcare hourly rate (still an unmodelled placeholder)", () => {
    renderLanding("en");
    expect(document.body.textContent).toMatch(/30-minute steps/i);
    expect(document.body.textContent).not.toMatch(/₾\s*20\s*(\/|per)?\s*hour/i);
  });

  it("shows no prices anywhere on the page, in either locale", () => {
    for (const locale of ["en", "ka"] as const) {
      cleanup();
      renderLanding(locale);
      expect(document.body.textContent).not.toContain("₾");
    }
  });

  it("rations buttons to the single Join us CTA", () => {
    renderLanding("en");
    // Every .btn on the page must be a Join us link to /signup — the header,
    // the mobile drawer, the closing band and the mobile sticky bar.
    const buttons = Array.from(document.querySelectorAll(".btn"));
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) {
      expect(b.getAttribute("href")).toBe("/signup");
    }
  });

  it("names the four things under one roof", () => {
    renderLanding("en");
    for (const label of ["Salon", "Terrace Café", "Shop", "Kids’ Space"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});
