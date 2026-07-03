import { expect, test } from "@playwright/test";

test("landing page renders the Nanuna hero", async ({ page }) => {
  await page.goto("/");

  // Hero headline (redesigned landing; e2e runs with the en locale seed)
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Self-care for moms",
  );

  // Auth CTAs now navigate to /signup and /login
  await expect(page.getByRole("link", { name: /Get started/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Log in/ }).first()).toBeVisible();
});
