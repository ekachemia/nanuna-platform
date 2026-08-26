import { expect, test } from "@playwright/test";

test("landing page renders the Nanuna hero", async ({ page }) => {
  await page.goto("/");

  // Hero headline (redesigned landing; e2e runs with the en locale seed)
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Self-care for moms",
  );

  // Auth entry is ONE button — Join us → /signup — with Log in as a text link.
  const join = page.getByRole("link", { name: /Join us/ }).first();
  await expect(join).toBeVisible();
  await expect(join).toHaveAttribute("href", "/signup");
  await expect(page.getByRole("link", { name: /Log in/ }).first()).toBeVisible();
});

test("landing page renders every layout-spec band", async ({ page }) => {
  await page.goto("/");

  // One section heading per pillar band, in document order.
  for (const name of [
    /Book your preferred service/, // salon
    /Enjoy panoramic views of the city/, // rooftop café
    /Special items you’ll fall in love with/, // shop
  ]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }

  // The café band carries three menus side by side.
  for (const name of [/Grown-Ups’ Menu/, /Kids’ Menu/, /Sweet Corner/]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }

  // In-page nav anchors the six nav links scroll to.
  for (const id of ["home", "services", "salon", "childcare", "bar", "shop", "contact"]) {
    await expect(page.locator(`#${id}`)).toHaveCount(1);
  }
});
