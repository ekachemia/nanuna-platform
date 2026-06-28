import { expect, test } from "@playwright/test";

/**
 * Children list — us_create_child_profile (Children list flat screen; AC-1 landing,
 * AC-3 scope, AC-5 multiple) — behavior-over-snapshot. Stubs GET /v1/profiles/children
 * via page.route at /app/children. Covers the required UI states (loading is
 * transient → ready; empty; error+retry; populated) and AC-3 (a 403 from the guard
 * redirects to /403, never painting children).
 */

const LIST = (u: URL) => u.pathname.endsWith("/v1/profiles/children") && true;

function child(over: Record<string, unknown> = {}) {
  return {
    id: "c1",
    motherId: "m1",
    name: "Nino",
    dateOfBirth: "2022-05-01",
    allergies: null,
    medicalNotes: null,
    specialNeeds: null,
    preferences: null,
    photoUrl: null,
    archivedAt: null,
    createdAt: "2026-06-29T00:00:00Z",
    updatedAt: "2026-06-29T00:00:00Z",
    ...over,
  };
}

test.describe("/app/children", () => {
  test("ac1_renders_title_and_add_action", async ({ page }) => {
    await page.route(LIST, (route) => route.fulfill({ status: 200, json: { children: [] } }));
    await page.goto("/app/children");
    await expect(page.getByRole("heading", { name: "My Children", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add child" }).first()).toHaveAttribute(
      "href",
      "/app/children/new",
    );
  });

  test("ac5_empty_state_prompts_to_add_first_child", async ({ page }) => {
    await page.route(LIST, (route) => route.fulfill({ status: 200, json: { children: [] } }));
    await page.goto("/app/children");
    await expect(
      page.getByText("You haven't added a child yet.", { exact: false }),
    ).toBeVisible();
  });

  test("ac5_lists_multiple_children_with_age", async ({ page }) => {
    await page.route(LIST, (route) =>
      route.fulfill({
        status: 200,
        json: { children: [child(), child({ id: "c2", name: "Ana", dateOfBirth: "2020-01-10" })] },
      }),
    );
    await page.goto("/app/children");
    await expect(page.getByRole("link", { name: /Nino/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ana/ })).toBeVisible();
    // Age derived from DOB and rendered via the {n} placeholder (AC-1 list display).
    await expect(page.getByText("4 yrs")).toBeVisible(); // 2022-05-01 as of 2026-06-29
  });

  test("error_state_shows_retry_then_recovers", async ({ page }) => {
    // Fail every load first (robust to React StrictMode's double effect in dev) so
    // the error state is the steady state; then swap the route + click Try again.
    await page.route(LIST, (route) => route.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/app/children");
    await expect(page.getByText("Couldn't load your children.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    await page.unroute(LIST);
    await page.route(LIST, (route) =>
      route.fulfill({ status: 200, json: { children: [child()] } }),
    );
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("link", { name: /Nino/ })).toBeVisible();
  });

  test("ac3_403_redirects_to_403_and_never_paints_children", async ({ page }) => {
    await page.route(LIST, (route) =>
      route.fulfill({ status: 403, json: { status: "forbidden" } }),
    );
    await page.goto("/app/children");
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Nino")).toHaveCount(0);
  });
});
