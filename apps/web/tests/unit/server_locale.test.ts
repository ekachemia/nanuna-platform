import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Unit test for the server locale resolver (lib/i18n/server.ts `getLocale()`).
 *
 * getLocale reads the `nanuna_locale` cookie via next/headers `cookies()` and
 * validates it with the shared `isLocale` guard. We mock next/headers so the
 * resolver is testable without an RSC request scope, and stub `server-only`
 * (a no-op guard module that otherwise throws outside a Server Component).
 */

// server-only throws when imported into a non-server bundle; in a unit test we
// neutralise it so the module under test can load.
vi.mock("server-only", () => ({}));

// Controls what cookies().get(name) returns for each test.
let cookieValue: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: (name: string) =>
      name === "nanuna_locale" && cookieValue !== undefined
        ? { name, value: cookieValue }
        : undefined,
  }),
}));

import { getLocale, LOCALE_COOKIE } from "../../lib/i18n/server";

afterEach(() => {
  cookieValue = undefined;
});

describe("getLocale (server cookie resolution)", () => {
  it("exports the canonical cookie name", () => {
    expect(LOCALE_COOKIE).toBe("nanuna_locale");
  });

  it("returns 'ka' when the cookie holds the Georgian locale", () => {
    cookieValue = "ka";
    expect(getLocale()).toBe("ka");
  });

  it("returns 'en' when the cookie holds the English locale", () => {
    cookieValue = "en";
    expect(getLocale()).toBe("en");
  });

  it("falls back to 'ka' when the cookie is missing", () => {
    cookieValue = undefined;
    expect(getLocale()).toBe("ka");
  });

  it("falls back to 'ka' when the cookie holds an unsupported value", () => {
    cookieValue = "fr";
    expect(getLocale()).toBe("ka");
  });

  it("falls back to 'ka' when the cookie holds garbage", () => {
    cookieValue = "not-a-locale-😈";
    expect(getLocale()).toBe("ka");
  });
});
