import { expect, test } from "@playwright/test";

/**
 * Create-staff form + Invite-sent confirmation — us_staff_accounts AC-1 / EDGE-1 /
 * EDGE-2 / AC-3 — behavior-over-snapshot. Stubs POST /v1/identity/staff via
 * page.route at /console/staff/new. Covers AC-1 (create → invite-sent), the role
 * selector offering ONLY operator roles (EDGE-2), EDGE-1 (email_in_use inline),
 * and AC-3 (a 403 from the guard redirects to /403, never painting the form's
 * success).
 */

const CREATE = (u: URL) => u.pathname.endsWith("/v1/identity/staff");

test.describe("/console/staff/new", () => {
  test("ac1_renders_form_with_email_and_role_fields (a11y)", async ({ page }) => {
    await page.goto("/console/staff/new");
    await expect(
      page.getByRole("heading", { name: "Create a staff account", level: 1 }),
    ).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Role", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send invite" })).toBeVisible();
  });

  test("edge2_role_selector_offers_only_reception_admin_and_nanuna", async ({ page }) => {
    await page.goto("/console/staff/new");
    const opts = page.getByLabel("Role", { exact: true }).locator("option");
    // Only the two operator roles (plus the "—" placeholder). mother / admin must
    // NEVER be selectable — asserted by value (EDGE-2).
    await expect(opts).toHaveCount(3);
    await expect(opts.nth(0)).toHaveAttribute("value", "");
    await expect(opts.nth(1)).toHaveAttribute("value", "reception_admin");
    await expect(opts.nth(2)).toHaveAttribute("value", "nanuna");
    const values = await opts.evaluateAll((els) =>
      els.map((e) => (e as HTMLOptionElement).value),
    );
    expect(values).not.toContain("admin");
    expect(values).not.toContain("mother");
  });

  test("ac1_create_staff_shows_invite_sent_confirmation", async ({ page }) => {
    let sentBody: unknown;
    await page.route(CREATE, async (route) => {
      sentBody = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        json: {
          status: "invited",
          user: {
            id: "u1",
            email: "nina@x.com",
            role: "nanuna",
            status: "invite_pending",
            createdAt: "2026-06-28T00:00:00Z",
          },
        },
      });
    });
    await page.goto("/console/staff/new");
    await page.getByLabel("Email", { exact: true }).fill("Nina@X.com");
    await page.getByLabel("Role", { exact: true }).selectOption("nanuna");
    await page.getByRole("button", { name: "Send invite" }).click();

    await expect(page.getByRole("heading", { name: "Invite sent", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to staff list" })).toHaveAttribute(
      "href",
      "/console/staff",
    );
    // Email normalized (trim + lowercase) and role sent server-side.
    expect(sentBody).toEqual({ email: "nina@x.com", role: "nanuna" });
  });

  test("ac1_blank_role_is_rejected_client_side_without_a_request", async ({ page }) => {
    let called = false;
    await page.route(CREATE, async (route) => {
      called = true;
      await route.fulfill({ status: 201, json: { status: "invited" } });
    });
    await page.goto("/console/staff/new");
    await page.getByLabel("Email", { exact: true }).fill("a@x.com");
    // leave role at the "—" placeholder
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByText("Select a role.")).toBeVisible();
    expect(called).toBe(false);
  });

  test("edge1_email_in_use_shows_inline_message", async ({ page }) => {
    await page.route(CREATE, async (route) => {
      await route.fulfill({ status: 201, json: { status: "email_in_use" } });
    });
    await page.goto("/console/staff/new");
    await page.getByLabel("Email", { exact: true }).fill("taken@x.com");
    await page.getByLabel("Role", { exact: true }).selectOption("reception_admin");
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByText("This email is already in use.")).toBeVisible();
    // Stays on the form (no invite-sent confirmation).
    await expect(page.getByRole("heading", { name: "Invite sent" })).toHaveCount(0);
  });

  test("ac3_non_admin_403_redirects_to_403_and_never_shows_invite_sent", async ({ page }) => {
    await page.route(CREATE, async (route) => {
      await route.fulfill({ status: 403, json: { status: "forbidden" } });
    });
    await page.goto("/console/staff/new");
    await page.getByLabel("Email", { exact: true }).fill("a@x.com");
    await page.getByLabel("Role", { exact: true }).selectOption("nanuna");
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByRole("heading", { name: "Invite sent" })).toHaveCount(0);
  });
});
