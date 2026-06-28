import { expect, test } from "@playwright/test";

/**
 * Forgot-password request (us_mother_login, AC-5 / EDGE-1) — behavior-over-snapshot.
 * Stubs POST /v1/identity/forgot-password via page.route. Asserts the neutral
 * reset-link-sent confirmation appears for ANY email (anti-enumeration), inline
 * validation, and the transport-error path.
 */

const FORGOT = (u: URL) => u.pathname.endsWith("/v1/identity/forgot-password");

test.describe("/forgot", () => {
  test("renders the request form with a labelled email field (a11y)", async ({ page }) => {
    await page.goto("/forgot");
    await expect(page.getByRole("heading", { name: "Reset your password", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to log in" })).toHaveAttribute("href", "/login");
  });

  test("inline_validation_blocks_submit_on_empty_email", async ({ page }) => {
    let called = false;
    await page.route(FORGOT, async (route) => {
      called = true;
      await route.fulfill({ json: { status: "reset_email_sent" } });
    });
    await page.goto("/forgot");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("Email is required.")).toBeVisible();
    expect(called).toBe(false);
  });

  test("ac5_existing_email_shows_neutral_confirmation", async ({ page }) => {
    await page.route(FORGOT, async (route) => {
      await route.fulfill({ json: { status: "reset_email_sent" } });
    });
    await page.goto("/forgot");
    await page.getByLabel("Email", { exact: true }).fill("m@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email", level: 1 })).toBeVisible();
    await expect(
      page.getByText("If an account exists for that email, we've sent a reset link."),
    ).toBeVisible();
  });

  test("edge1_unknown_email_shows_the_identical_neutral_confirmation", async ({ page }) => {
    // Anti-enumeration: server is neutral for any email; the UI must not differ.
    await page.route(FORGOT, async (route) => {
      await route.fulfill({ json: { status: "reset_email_sent" } });
    });
    await page.goto("/forgot");
    await page.getByLabel("Email", { exact: true }).fill("ghost@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(
      page.getByText("If an account exists for that email, we've sent a reset link."),
    ).toBeVisible();
  });

  test("transport_error_keeps_form_editable_and_shows_alert", async ({ page }) => {
    await page.route(FORGOT, async (route) => {
      await route.fulfill({ status: 500, json: { message: "boom" } });
    });
    await page.goto("/forgot");
    await page.getByLabel("Email", { exact: true }).fill("m@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
  });
});
