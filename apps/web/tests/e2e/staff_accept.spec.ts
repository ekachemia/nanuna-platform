import { expect, test } from "@playwright/test";

/**
 * Set-password (staff invitee) — us_staff_accounts AC-2 / EDGE-3 — behavior-over-
 * snapshot. Stubs POST /v1/identity/staff/set-password via page.route at
 * /staff/accept/:token. Covers AC-2 (valid invite → success + log-in CTA), the
 * 8-char boundary + confirm-match validation, and EDGE-3 (expired/used invite →
 * "Invite expired"). The invite token_hash from the path is forwarded to the server.
 */

const SET_PW = (u: URL) => u.pathname.endsWith("/v1/identity/staff/set-password");

test.describe("/staff/accept/:token", () => {
  test("renders the set-password form with labelled fields (a11y)", async ({ page }) => {
    await page.goto("/staff/accept/inv123");
    await expect(page.getByRole("heading", { name: "Set your password", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Confirm password", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Set password" })).toBeVisible();
  });

  test("ac2_validation_rejects_short_and_mismatched_passwords", async ({ page }) => {
    let called = false;
    await page.route(SET_PW, async (route) => {
      called = true;
      await route.fulfill({ json: { status: "password_set" } });
    });
    await page.goto("/staff/accept/inv123");
    await page.getByLabel("Password", { exact: true }).fill("short12"); // 7 chars
    await page.getByLabel("Confirm password", { exact: true }).fill("different");
    await page.getByRole("button", { name: "Set password" }).click();
    await expect(page.getByText("Password must be at least 8 characters.")).toBeVisible();
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    expect(called).toBe(false);
  });

  test("ac2_valid_invite_and_password_shows_success_with_login_cta", async ({ page }) => {
    let sentBody: unknown;
    await page.route(SET_PW, async (route) => {
      sentBody = route.request().postDataJSON();
      await route.fulfill({ json: { status: "password_set" } });
    });
    await page.goto("/staff/accept/inv123");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Set password" }).click();

    await expect(page.getByRole("heading", { name: "Password set", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
    // The single-use invite token_hash from the path is forwarded to the server.
    expect(sentBody).toEqual({ tokenHash: "inv123", password: "password1" });
  });

  test("edge3_expired_or_used_invite_shows_invite_expired", async ({ page }) => {
    await page.route(SET_PW, async (route) => {
      await route.fulfill({ json: { status: "invite_expired_or_used" } });
    });
    await page.goto("/staff/accept/oldinvite");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Set password" }).click();

    await expect(page.getByRole("heading", { name: "Invite expired", level: 1 })).toBeVisible();
    // No password was set — no log-in CTA on the expired panel.
    await expect(page.getByRole("link", { name: "Log in" })).toHaveCount(0);
  });

  test("transport_error_keeps_form_editable", async ({ page }) => {
    await page.route(SET_PW, async (route) => {
      await route.fulfill({ status: 500, json: { message: "boom" } });
    });
    await page.goto("/staff/accept/inv123");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Set password" }).click();
    await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Set password" })).toBeVisible();
  });
});
