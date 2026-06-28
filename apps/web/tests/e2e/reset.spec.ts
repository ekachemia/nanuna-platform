import { expect, test } from "@playwright/test";

/**
 * Set-new-password (us_mother_login, AC-6 / EDGE-2) — behavior-over-snapshot.
 * Stubs POST /v1/identity/reset-password via page.route at /reset/:token. Covers
 * AC-6 (valid token → success), the 8-char boundary + confirm-match validation,
 * and EDGE-2 (expired/used/invalid token → reset-failed with "request a new link").
 */

const RESET = (u: URL) => u.pathname.endsWith("/v1/identity/reset-password");

test.describe("/reset/:token", () => {
  test("renders the set-password form with labelled fields (a11y)", async ({ page }) => {
    await page.goto("/reset/tok123");
    await expect(page.getByRole("heading", { name: "Set a new password", level: 1 })).toBeVisible();
    await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Confirm new password", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Set new password" })).toBeVisible();
  });

  test("ac6_validation_rejects_short_and_mismatched_passwords", async ({ page }) => {
    let called = false;
    await page.route(RESET, async (route) => {
      called = true;
      await route.fulfill({ json: { status: "password_updated" } });
    });
    await page.goto("/reset/tok123");
    await page.getByLabel("New password", { exact: true }).fill("short12"); // 7 chars
    await page.getByLabel("Confirm new password", { exact: true }).fill("different");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Password must be at least 8 characters.")).toBeVisible();
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    expect(called).toBe(false);
  });

  test("ac6_valid_token_and_password_shows_success_with_login_cta", async ({ page }) => {
    let sentBody: unknown;
    await page.route(RESET, async (route) => {
      sentBody = route.request().postDataJSON();
      await route.fulfill({ json: { status: "password_updated" } });
    });
    await page.goto("/reset/tok123");
    await page.getByLabel("New password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm new password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Set new password" }).click();

    await expect(
      page.getByRole("heading", { name: "Your password has been changed", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
    // The single-use recovery token_hash from the path is forwarded to the server.
    expect(sentBody).toEqual({ tokenHash: "tok123", password: "password1" });
  });

  test("edge2_expired_or_used_token_shows_reset_failed_with_request_new", async ({ page }) => {
    await page.route(RESET, async (route) => {
      await route.fulfill({ json: { status: "expired_or_used" } });
    });
    await page.goto("/reset/oldtoken");
    await page.getByLabel("New password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm new password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Set new password" }).click();

    await expect(
      page.getByRole("heading", { name: "This link is no longer valid", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/forgot",
    );
  });

  test("transport_error_keeps_form_editable", async ({ page }) => {
    await page.route(RESET, async (route) => {
      await route.fulfill({ status: 500, json: { message: "boom" } });
    });
    await page.goto("/reset/tok123");
    await page.getByLabel("New password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm new password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Set new password" })).toBeVisible();
  });
});
