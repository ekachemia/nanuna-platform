import { expect, test } from "@playwright/test";

/**
 * Forbidden / not-authorized screen (/403) — us_role_access_control AC-6 / EDGE-1.
 * Behavior-over-snapshot: asserts user-observable structure, neutral copy, the
 * recovery link, and the absence of any leaked tenant data.
 */
test.describe("/403 Forbidden", () => {
  test("renders the neutral not-authorized notice with a recovery link", async ({
    page,
  }) => {
    await page.goto("/403");

    // Labelled region for screen readers (ux.md a11y).
    await expect(page.getByRole("region", { name: /access restricted|წვდომა შეზღუდულია/i })).toBeVisible();

    // Headline in the active locale (the suite seeds nanuna_locale=en). The page
    // now renders a SINGLE locale (PR B runtime-locale sweep) rather than the old
    // side-by-side English+Georgian pair.
    await expect(
      page.getByRole("heading", { name: "You don't have access to this", level: 1 }),
    ).toBeVisible();

    // Neutral body — does not confirm the resource exists.
    await expect(
      page.getByText("This page or item isn't available to your account."),
    ).toBeVisible();

    // Recovery CTA is a real link in tab order.
    await expect(
      page.getByRole("link", { name: /Back to home|მთავარ გვერდზე/i }),
    ).toBeVisible();
  });

  test("leaks no tenant/resource data (anti-enumeration EDGE-1)", async ({ page }) => {
    await page.goto("/403");
    const body = (await page.locator("body").innerText()).toLowerCase();
    // No owner/id/resource hints anywhere on the terminal denial screen.
    for (const leak of ["mother_id", "owner", "child id", "wallet", "does not exist", "not found"]) {
      expect(body).not.toContain(leak);
    }
  });

  test("moves focus to the heading on entry", async ({ page }) => {
    await page.goto("/403");
    const focusedTag = await page.evaluate(() => document.activeElement?.tagName);
    expect(focusedTag).toBe("H1");
  });
});
