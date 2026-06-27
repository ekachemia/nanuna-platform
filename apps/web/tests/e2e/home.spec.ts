import { expect, test } from "@playwright/test";

test("landing page renders the Nanuna hero", async ({ page }) => {
  await page.goto("/");

  // Hero headline
  await expect(
    page.getByRole("heading", {
      name: "Beauty & wellness with built-in childcare",
      level: 1,
    }),
  ).toBeVisible();

  // Primary (coral) and secondary CTAs from the app map's Public/Auth shell
  await expect(page.getByRole("link", { name: /Get started/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Log in/ }).first()).toBeVisible();
});
