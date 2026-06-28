import { expect, test } from "@playwright/test";

/**
 * Staff list (admin) + role-change control — us_staff_accounts AC-3 (admin view) /
 * AC-4 (role change) / EDGE-4 — behavior-over-snapshot. Stubs GET /v1/identity/staff
 * and PATCH /v1/identity/staff/:id/role via page.route at /console/staff. Covers the
 * required UI states (loading→list, empty, error+retry), AC-4 (role change →
 * success), EDGE-4 (last_admin_protected surfaced), and AC-3 (a 403 redirects to
 * /403, never painting staff data).
 */

const LIST = (u: URL) => u.pathname.endsWith("/v1/identity/staff");
const ROLE = (u: URL) => /\/v1\/identity\/staff\/[^/]+\/role$/.test(u.pathname);

const STAFF = [
  {
    id: "u1",
    email: "rina@x.com",
    role: "reception_admin",
    status: "active",
    createdAt: "2026-06-28T00:00:00Z",
  },
  {
    id: "u2",
    email: "nino@x.com",
    role: "nanuna",
    status: "invite_pending",
    createdAt: "2026-06-28T00:00:00Z",
  },
];

test.describe("/console/staff", () => {
  test("ac3_admin_list_shows_staff_and_their_roles", async ({ page }) => {
    await page.route(LIST, async (route) => {
      await route.fulfill({ json: { staff: STAFF } });
    });
    await page.goto("/console/staff");
    await expect(page.getByRole("heading", { name: "Staff", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: "rina@x.com", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "nino@x.com", exact: true })).toBeVisible();
    // Roles rendered via i18n labels (the Role-column cells, exact match).
    await expect(page.getByRole("cell", { name: "Reception admin", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Nanuna", exact: true })).toBeVisible();
    // Create CTA present.
    await expect(page.getByRole("link", { name: "Create account" })).toHaveAttribute(
      "href",
      "/console/staff/new",
    );
  });

  test("empty_state_when_no_staff", async ({ page }) => {
    await page.route(LIST, async (route) => {
      await route.fulfill({ json: { staff: [] } });
    });
    await page.goto("/console/staff");
    await expect(page.getByText("No staff accounts yet. Create the first one.")).toBeVisible();
  });

  test("error_state_offers_retry_then_recovers", async ({ page }) => {
    // Fail every load until the test re-routes — robust to React StrictMode's
    // double-mount in dev (a "first call fails" counter would be consumed twice).
    await page.route(LIST, async (route) => {
      await route.fulfill({ status: 500, json: { message: "boom" } });
    });
    await page.goto("/console/staff");
    await expect(page.getByText("Couldn't load staff. Please try again.")).toBeVisible();

    // Now make the endpoint healthy and retry — the list recovers.
    await page.unroute(LIST);
    await page.route(LIST, async (route) => {
      await route.fulfill({ json: { staff: STAFF } });
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("cell", { name: "rina@x.com", exact: true })).toBeVisible();
  });

  test("ac4_change_role_updates_and_confirms", async ({ page }) => {
    let patchBody: unknown;
    await page.route(LIST, async (route) => {
      await route.fulfill({ json: { staff: STAFF } });
    });
    await page.route(ROLE, async (route) => {
      patchBody = route.request().postDataJSON();
      await route.fulfill({
        json: { status: "role_changed", from: "reception_admin", to: "nanuna" },
      });
    });
    await page.goto("/console/staff");
    await expect(page.getByRole("cell", { name: "rina@x.com", exact: true })).toBeVisible();

    // The rina row (reception_admin) — change to nanuna and save.
    const row = page.getByRole("row").filter({ hasText: "rina@x.com" });
    await row.getByRole("combobox").selectOption("nanuna");
    await row.getByRole("button", { name: "Save" }).click();

    await expect(row.getByText("Role updated.")).toBeVisible();
    expect(patchBody).toEqual({ role: "nanuna" });
  });

  test("edge4_last_admin_protected_is_surfaced", async ({ page }) => {
    await page.route(LIST, async (route) => {
      await route.fulfill({ json: { staff: STAFF } });
    });
    await page.route(ROLE, async (route) => {
      await route.fulfill({ json: { status: "last_admin_protected" } });
    });
    await page.goto("/console/staff");
    const row = page.getByRole("row").filter({ hasText: "rina@x.com" });
    await row.getByRole("combobox").selectOption("nanuna");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.getByText("The last admin's role can't be changed.")).toBeVisible();
  });

  test("role_select_offers_only_operator_roles", async ({ page }) => {
    await page.route(LIST, async (route) => {
      await route.fulfill({ json: { staff: STAFF } });
    });
    await page.goto("/console/staff");
    const row = page.getByRole("row").filter({ hasText: "rina@x.com" });
    const opts = row.getByRole("combobox").locator("option");
    // ONLY the two operator roles — never mother/admin (EDGE-2). Assert by value
    // (option innerText of a native <select> is not reliably readable when closed).
    await expect(opts).toHaveCount(2);
    await expect(opts.nth(0)).toHaveAttribute("value", "reception_admin");
    await expect(opts.nth(1)).toHaveAttribute("value", "nanuna");
  });

  test("ac3_non_admin_403_redirects_to_403_and_never_paints_staff", async ({ page }) => {
    await page.route(LIST, async (route) => {
      await route.fulfill({ status: 403, json: { status: "forbidden" } });
    });
    await page.goto("/console/staff");
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("rina@x.com")).toHaveCount(0);
  });
});
