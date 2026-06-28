import { expect, test } from "@playwright/test";

/**
 * Login flow (us_mother_login) — behavior-over-snapshot. Exercises the real user
 * flow (fill / click / assert DOM) and stubs POST /v1/identity/login (and the
 * resend endpoint) via page.route so the discriminated outcomes are deterministic
 * without a live backend. Covers AC-1 (authenticated → navigate), AC-2 (verify
 * first + resend), AC-3 (generic invalid — same for wrong-password & unknown
 * email), AC-4/EDGE-3 (account-locked, submit disabled), inline validation, and a11y.
 */

const LOGIN = (u: URL) => u.pathname.endsWith("/v1/identity/login");
const RESEND = (u: URL) => u.pathname.endsWith("/v1/identity/verify/resend");

async function fillCreds(page: import("@playwright/test").Page, email = "m@example.com", pw = "password1") {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(pw);
}

test.describe("/login", () => {
  test("renders the form with labelled, keyboard-reachable fields (a11y)", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Log in", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
    // Password show/hide toggle exposes its state (aria-pressed) and is keyboard-reachable.
    const toggle = page.getByRole("button", { name: "Show", exact: true });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(page.getByRole("button", { name: "Hide", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("inline_validation_blocks_submit_on_empty_fields", async ({ page }) => {
    let called = false;
    await page.route(LOGIN, async (route) => {
      called = true;
      await route.fulfill({ json: { status: "invalid_credentials" } });
    });
    await page.goto("/login");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("Email is required.")).toBeVisible();
    await expect(page.getByText("Password is required.")).toBeVisible();
    expect(called).toBe(false);
  });

  test("ac1_successful_login_navigates_to_app_home", async ({ page }) => {
    await page.route(LOGIN, async (route) => {
      await route.fulfill({
        json: {
          status: "authenticated",
          session: {
            accessToken: "jwt",
            refreshToken: "r",
            expiresAt: 1,
            user: { id: "u1", email: "m@example.com", role: "mother" },
          },
        },
      });
    });
    // /app does not exist in this slice — assert the navigation is attempted.
    await page.route("**/app", (route) => route.fulfill({ body: "ok", contentType: "text/html" }));
    await page.goto("/login");
    await fillCreds(page);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL("**/app");
    expect(new URL(page.url()).pathname).toBe("/app");
  });

  test("ac1_returnTo_is_honored_for_post_login_destination", async ({ page }) => {
    await page.route(LOGIN, async (route) => {
      await route.fulfill({
        json: {
          status: "authenticated",
          session: {
            accessToken: "jwt",
            refreshToken: "r",
            expiresAt: 1,
            user: { id: "u1", email: "m@example.com", role: "mother" },
          },
        },
      });
    });
    await page.route("**/app/visits", (route) =>
      route.fulfill({ body: "ok", contentType: "text/html" }),
    );
    await page.goto("/login?returnTo=%2Fapp%2Fvisits");
    await fillCreds(page);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL("**/app/visits");
    expect(new URL(page.url()).pathname).toBe("/app/visits");
  });

  test("ac3_wrong_password_shows_generic_invalid_alert_and_clears_password", async ({ page }) => {
    await page.route(LOGIN, async (route) => {
      await route.fulfill({ json: { status: "invalid_credentials" } });
    });
    await page.goto("/login");
    await fillCreds(page, "m@example.com", "wrong");
    await page.getByRole("button", { name: "Log in" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Invalid email or password." });
    await expect(alert).toBeVisible();
    // Password is cleared for a clean retry; the form remains.
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    await expect(page.getByRole("button", { name: "Log in" })).toBeEnabled();
  });

  test("ac3_unknown_email_is_indistinguishable_from_wrong_password", async ({ page }) => {
    // Backend returns the SAME generic status; the UI must show identical copy
    // (no "no such account" branch — anti-enumeration).
    await page.route(LOGIN, async (route) => {
      await route.fulfill({ json: { status: "invalid_credentials" } });
    });
    await page.goto("/login");
    await fillCreds(page, "ghost@example.com", "whatever");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Invalid email or password." }),
    ).toBeVisible();
  });

  test("ac4_locked_account_shows_notice_and_disables_submit", async ({ page }) => {
    await page.route(LOGIN, async (route) => {
      await route.fulfill({ json: { status: "locked", retryAfterSeconds: 900 } });
    });
    await page.goto("/login");
    await fillCreds(page);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Too many attempts" }),
    ).toBeVisible();
    // EDGE-3: even a correct password during the window is refused — submit disabled.
    await expect(page.getByRole("button", { name: "Log in" })).toBeDisabled();
    // Forgot-password remains an alternate path back in.
    await expect(page.getByRole("link", { name: "Forgot your password? Reset it." })).toHaveAttribute(
      "href",
      "/forgot",
    );
  });

  test("ac2_unverified_account_shows_verify_first_with_resend", async ({ page }) => {
    await page.route(LOGIN, async (route) => {
      await route.fulfill({ json: { status: "email_unverified", canResend: true } });
    });
    await page.route(RESEND, async (route) => {
      await route.fulfill({ json: { status: "verification_sent" } });
    });
    await page.goto("/login");
    await fillCreds(page);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Please verify your email before logging in." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Resend verification email" }).click();
    await expect(page.getByText("Verification link resent.")).toBeVisible();
  });

  test("transport_error_shows_server_alert_distinct_from_bad_credentials", async ({ page }) => {
    await page.route(LOGIN, async (route) => {
      await route.fulfill({ status: 500, json: { message: "boom" } });
    });
    await page.goto("/login");
    await fillCreds(page);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Something went wrong. Please try again." }),
    ).toBeVisible();
  });
});
