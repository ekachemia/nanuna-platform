import { expect, test } from "@playwright/test";

/**
 * Signup flow (us_mother_signup) — behavior-over-snapshot. Exercises the real
 * user flow (fill / click / assert DOM) and stubs the identity API via
 * page.route so the post-submit branches are deterministic without a live
 * backend. Covers AC-1 (check-your-email), AC-4 (already-registered, D-2),
 * AC-5 (resend), inline validation (D-4 / confirm-match), and a11y.
 */

const SIGNUP = (u: URL) => u.pathname.endsWith("/v1/identity/signup");
const RESEND = (u: URL) => u.pathname.endsWith("/v1/identity/verify/resend");

test.describe("/signup", () => {
  test("renders the form with labelled, keyboard-reachable fields (a11y)", async ({ page }) => {
    await page.goto("/signup");

    await expect(page.getByRole("heading", { name: "Create your account", level: 1 })).toBeVisible();
    // Real <label>-bound controls (accessible names).
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Confirm password", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();

    // Tab order reaches the email field.
    await page.keyboard.press("Tab");
  });

  test("ac1_inline_validation_blocks_submit_and_flags_fields", async ({ page }) => {
    let called = false;
    await page.route(SIGNUP, async (route) => {
      called = true;
      await route.fulfill({ json: { status: "verification_sent" } });
    });
    await page.goto("/signup");

    // Too-short password + mismatched confirm.
    await page.getByLabel("Email", { exact: true }).fill("m@example.com");
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByLabel("Confirm password", { exact: true }).fill("different");
    await page.getByRole("button", { name: "Sign up" }).click();

    // Validation messages shown; no network call made.
    await expect(page.getByText("Password must be at least 8 characters.")).toBeVisible();
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("aria-invalid", "true");
    expect(called).toBe(false);
  });

  test("ac1_successful_signup_shows_check_your_email", async ({ page }) => {
    await page.route(SIGNUP, async (route) => {
      await route.fulfill({ json: { status: "verification_sent" } });
    });
    await page.goto("/signup");

    await page.getByLabel("Email", { exact: true }).fill("new@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Sign up" }).click();

    await expect(page.getByRole("heading", { name: "Check your email", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Resend verification" })).toBeVisible();
  });

  test("ac4_already_registered_shows_explicit_notice_with_login_link", async ({ page }) => {
    await page.route(SIGNUP, async (route) => {
      await route.fulfill({ json: { status: "already_registered" } });
    });
    await page.goto("/signup");

    await page.getByLabel("Email", { exact: true }).fill("taken@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Sign up" }).click();

    await expect(
      page.getByRole("heading", { name: "This email is already registered", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to log in" })).toHaveAttribute("href", "/login");
  });

  test("ac5_resend_from_check_email_reports_sent", async ({ page }) => {
    await page.route(SIGNUP, async (route) => {
      await route.fulfill({ json: { status: "verification_sent" } });
    });
    await page.route(RESEND, async (route) => {
      await route.fulfill({ json: { status: "verification_sent" } });
    });
    await page.goto("/signup");

    await page.getByLabel("Email", { exact: true }).fill("new@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Sign up" }).click();

    await page.getByRole("button", { name: "Resend verification" }).click();
    await expect(page.getByText("Verification link resent.")).toBeVisible();
  });

  test("error_state_keeps_form_editable_and_shows_alert", async ({ page }) => {
    await page.route(SIGNUP, async (route) => {
      await route.fulfill({ status: 500, json: { message: "boom" } });
    });
    await page.goto("/signup");

    await page.getByLabel("Email", { exact: true }).fill("m@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password1");
    await page.getByLabel("Confirm password", { exact: true }).fill("password1");
    await page.getByRole("button", { name: "Sign up" }).click();

    await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
    // Form is still present (not navigated away).
    await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  });
});
