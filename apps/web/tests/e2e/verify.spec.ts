import { expect, test } from "@playwright/test";

/**
 * Verification-link landing (us_mother_signup, AC-2 / EDGE-2/3/4) —
 * behavior-over-snapshot. The page runs Supabase auth.verifyOtp client-side; we
 * stub the Supabase auth endpoint via page.route so each result state is
 * deterministic without a live token. Covers verified (AC-2), expired (EDGE-2),
 * invalid (EDGE-4), and the missing-token short-circuit, plus the resend
 * affordance on failure (AC-5).
 */

const SUPABASE_AUTH = (u: URL) => u.pathname.includes("/auth/v1/");
const RESEND = (u: URL) => u.pathname.endsWith("/v1/identity/verify/resend");

/** Stub the Supabase verifyOtp call with success or a given error message. */
async function stubVerify(page: import("@playwright/test").Page, opts: { ok: boolean; message?: string }) {
  await page.route(SUPABASE_AUTH, async (route) => {
    if (opts.ok) {
      await route.fulfill({
        json: { access_token: "x", token_type: "bearer", user: { id: "u1" } },
      });
    } else {
      await route.fulfill({
        status: 401,
        json: { error: "invalid", error_description: opts.message ?? "invalid", msg: opts.message ?? "invalid" },
      });
    }
  });
}

test.describe("/verify", () => {
  test("ac2_valid_token_shows_verification_success_with_login_cta", async ({ page }) => {
    await stubVerify(page, { ok: true });
    await page.goto("/verify?token_hash=good-token");

    await expect(page.getByRole("region", { name: /email verification/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Email verified", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
  });

  test("edge2_expired_token_shows_expired_notice_with_resend", async ({ page }) => {
    await stubVerify(page, { ok: false, message: "Token has expired or is invalid" });
    await page.goto("/verify?token_hash=expired-token");

    await expect(page.getByRole("heading", { name: "Link expired", level: 1 })).toBeVisible();
    // Resend affordance reachable.
    await expect(page.getByRole("button", { name: "Send a new link" })).toBeVisible();
  });

  test("edge4_missing_token_shows_invalid_without_calling_supabase", async ({ page }) => {
    let called = false;
    await page.route(SUPABASE_AUTH, async (route) => {
      called = true;
      await route.fulfill({ json: {} });
    });
    await page.goto("/verify");

    await expect(page.getByRole("heading", { name: "Invalid link", level: 1 })).toBeVisible();
    expect(called).toBe(false);
  });

  test("edge2_resend_from_failure_requires_email_then_reports_sent", async ({ page }) => {
    await stubVerify(page, { ok: false, message: "Token has expired" });
    await page.route(RESEND, async (route) => {
      await route.fulfill({ json: { status: "verification_sent" } });
    });
    await page.goto("/verify?token_hash=expired-token");

    // Empty email is rejected inline.
    await page.getByRole("button", { name: "Send a new link" }).click();
    await expect(page.getByText("Enter your email.")).toBeVisible();

    // Provide an email, resend reports success.
    await page.getByLabel("Email", { exact: true }).fill("m@example.com");
    await page.getByRole("button", { name: "Send a new link" }).click();
    await expect(page.getByText("A new verification link has been sent.")).toBeVisible();
  });
});
