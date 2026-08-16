import { expect, test } from "@playwright/test";

/**
 * Slow-request feedback on the auth forms.
 *
 * The API sleeps when idle (Render free plan): the first request after a quiet
 * spell waits for the container to boot — ~22s measured, versus ~0.13s warm.
 * Over that long a disabled button reads as frozen and people refresh, which
 * restarts the wait. These tests pin the two things that prevent that: a moving
 * spinner immediately, and an honest explanation once the wait is genuinely long.
 *
 * The e2e suite runs the ENGLISH catalog (global-setup seeds nanuna_locale=en).
 */

const LOGIN = (u: URL) => u.pathname === "/v1/identity/login";

/** Hold the login response open for `ms` to imitate a cold start. */
async function slowLogin(page: import("@playwright/test").Page, ms: number) {
  await page.route(LOGIN, async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.fulfill({ status: 401, json: { status: "invalid_credentials" } });
  });
}

test("a slow sign-in shows a spinner and disables the button immediately", async ({
  page,
}) => {
  await slowLogin(page, 6000);
  await page.goto("/login");

  await page.getByLabel("Email").fill("mother@example.com");
  await page.locator("input[name='password']").fill("hunter2hunter2");

  // Select by type, not by label: the label changes while submitting.
  const submit = page.locator("button[type='submit']");
  await submit.click();

  // Immediate: something is moving, and the form cannot be double-submitted.
  await expect(page.locator(".spinner")).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAttribute("aria-busy", "true");
});

test("after a few seconds it explains the wait instead of looking frozen", async ({
  page,
}) => {
  await slowLogin(page, 9000);
  await page.goto("/login");

  await page.getByLabel("Email").fill("mother@example.com");
  await page.locator("input[name='password']").fill("hunter2hunter2");
  await page.getByRole("button", { name: /Log in/i }).click();

  // Not shown straight away — a fast sign-in must never show it.
  await expect(page.locator(".pending-hint")).toBeHidden();

  // ...but it appears once the wait is genuinely long, and tells her not to refresh.
  await expect(page.locator(".pending-hint")).toBeVisible({ timeout: 8000 });
  await expect(page.locator(".pending-hint")).toContainText("don’t refresh");
});

test("a fast sign-in never shows the slow hint", async ({ page }) => {
  await page.route(LOGIN, (route) =>
    route.fulfill({ status: 401, json: { status: "invalid_credentials" } }),
  );
  await page.goto("/login");

  await page.getByLabel("Email").fill("mother@example.com");
  await page.locator("input[name='password']").fill("hunter2hunter2");
  await page.getByRole("button", { name: /Log in/i }).click();

  // The failure notice arrives; the hint never does, and the spinner is gone.
  await expect(page.locator("div[role='alert']").first()).toBeVisible();
  await expect(page.locator(".pending-hint")).toHaveCount(0);
  await expect(page.locator(".spinner")).toHaveCount(0);
});

test("sign-up gets the same treatment", async ({ page }) => {
  await page.route(
    (u) => u.pathname === "/v1/identity/signup",
    async (route) => {
      await new Promise((r) => setTimeout(r, 9000));
      await route.fulfill({ status: 500, json: {} });
    },
  );
  await page.goto("/signup");

  await page.getByLabel("Email").fill("new@example.com");
  await page.locator("input[name='password']").fill("hunter2hunter2");
  await page.locator("input[name='confirmPassword'], input[name='confirm']").first()
    .fill("hunter2hunter2");
  await page.getByRole("button", { name: /Sign up|Create/i }).click();

  await expect(page.locator(".spinner")).toBeVisible();
  await expect(page.locator(".pending-hint")).toBeVisible({ timeout: 8000 });
});
