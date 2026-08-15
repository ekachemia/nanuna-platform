import { expect, test } from "@playwright/test";

/**
 * Auth shell (Specs v2 · AUTH · SLOTS). Covers the frame, not the credential
 * logic — us_mother_login / us_mother_signup keep their own specs.
 */

test("login renders the split shell with exactly one header", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");

  // Ticker sits above the logo-only header.
  await expect(page.locator(".ticker")).toBeVisible();

  // Exactly one top bar: the global AppHeader must be suppressed here, or the
  // page stacks two headers (the bug this shell replaced).
  await expect(page.locator("header")).toHaveCount(1);

  // The logo links home, and there is no nav on the auth page.
  await expect(page.locator(".auth-head a[aria-label='Nanuna']")).toHaveAttribute("href", "/");
  await expect(page.locator(".auth-head nav")).toHaveCount(0);

  // Brand panel: blob photo plus two proof chips (desktop only).
  await expect(page.locator(".auth-blob")).toBeVisible();
  await expect(page.locator(".auth-proof li")).toHaveCount(2);
});

test("the panel switches between log in and sign up", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Log in");

  await page.getByRole("link", { name: /Create an account/i }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Create");

  // Sign-up carries the one extra field the spec calls for.
  await expect(page.getByLabel("Confirm password")).toBeVisible();

  // ...and switches back.
  await page.getByRole("link", { name: /Log in/i }).first().click();
  await expect(page).toHaveURL(/\/login$/);
});

test("password show/hide toggle reveals the value without resizing the field", async ({
  page,
}) => {
  await page.goto("/login");
  const password = page.locator("#\\:R2mH1\\:, input[name='password']").last();
  await password.fill("hunter2");
  await expect(password).toHaveAttribute("type", "password");

  const box = await password.boundingBox();
  await page.getByRole("button", { name: /Show/i }).click();
  await expect(password).toHaveAttribute("type", "text");

  // The toggle sits in a flex row beside the input; it must not squash it.
  const after = await password.boundingBox();
  expect(Math.abs((after?.width ?? 0) - (box?.width ?? 0))).toBeLessThan(2);
  expect(after?.height).toBeGreaterThan(40);
});

test("neither auth page scrolls vertically on a laptop viewport", async ({ page }) => {
  // The panel must fit the fold — sign-up is the tall one (three fields).
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
  ]) {
    for (const route of ["/login", "/signup"]) {
      await page.setViewportSize(size);
      await page.goto(route);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      );
      expect(
        overflow,
        `${route} at ${size.width}x${size.height} overflows by ${overflow}px`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test("the header matches the landing header, with no dashed rule", async ({ page }) => {
  await page.goto("/login");
  const bar = await page.locator(".auth-head").evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.borderBottomStyle, width: s.borderBottomWidth };
  });
  // The landing uses a 1px SOLID hairline; the dashed rule is gone for good.
  expect(bar.style).toBe("solid");
  expect(bar.width).toBe("1px");
});

test("the brand panel collapses to a single blob on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");

  await expect(page.locator(".auth-blob")).toBeVisible();
  // Proof chips are desktop-only — on a phone the form must come first.
  await expect(page.locator(".auth-proof")).toBeHidden();
});
