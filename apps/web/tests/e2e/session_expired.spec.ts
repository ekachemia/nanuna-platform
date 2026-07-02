import { expect, test } from "@playwright/test";

/**
 * Session-expired / re-login (/login?expired=1) — us_role_access_control EDGE-4.
 * Reuses the us_mother_login form; this story only adds the expired banner +
 * return-to. Behavior-over-snapshot.
 */
test.describe("/login?expired=1 Session-expired", () => {
  test("shows the role=status expired banner above the login form", async ({ page }) => {
    await page.goto("/login?expired=1");

    const banner = page.getByRole("status");
    await expect(banner).toBeVisible();
    // Single active-locale render (PR B): the suite seeds nanuna_locale=en, so
    // the banner shows English only (no more side-by-side Georgian twin).
    await expect(banner).toContainText("Your session has expired. Please log in again.");

    // The standard login form (from us_mother_login) is still present.
    await expect(page.getByRole("heading", { name: "Log in", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
  });

  test("does not show the banner on a normal /login visit", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("status")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Log in", level: 1 })).toBeVisible();
  });

  test("preserves a safe returnTo as a hidden field, drops an unsafe one", async ({
    page,
  }) => {
    await page.goto("/login?expired=1&returnTo=%2Fapp%2Fvisits");
    await expect(page.locator('input[name="returnTo"]')).toHaveValue("/app/visits");

    await page.goto("/login?expired=1&returnTo=https%3A%2F%2Fevil.test");
    await expect(page.locator('input[name="returnTo"]')).toHaveCount(0);
  });
});
