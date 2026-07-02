import { expect, test, type Route } from "@playwright/test";

/**
 * My tab — a MOTHER reads HER OWN open visit (us_open_visit; /app/tab). Binds
 * GET /v1/billing/visits/me. Covers the required UI states: populated (open tab with the
 * VAT-inclusive ₾ total), empty (404 — no open visit, a friendly message not an error), and
 * error+retry. behavior-over-snapshot; stubs the merged backend via page.route.
 */

const ME = (u: URL) => u.pathname === "/v1/billing/visits/me";

const MY_VISIT = {
  id: "v1",
  motherId: "11111111-1111-1111-1111-111111111111",
  status: "open",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 0,
};

test.describe("/app/tab — my own tab", () => {
  test("mother_sees_own_open_tab_with_vat_inclusive_total", async ({ page }) => {
    await page.route(ME, async (route: Route) => route.fulfill({ status: 200, json: MY_VISIT }));
    await page.goto("/app/tab");
    await expect(page.getByRole("heading", { name: "My tab", level: 1 })).toBeVisible();
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾0.00")).toBeVisible();
  });

  test("empty_state_when_no_open_visit_404", async ({ page }) => {
    await page.route(ME, async (route: Route) => route.fulfill({ status: 404, json: {} }));
    await page.goto("/app/tab");
    await expect(page.getByText("You don't have an open visit right now.")).toBeVisible();
  });

  test("error_state_offers_retry_then_recovers", async ({ page }) => {
    await page.route(ME, async (route: Route) => route.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/app/tab");
    await expect(page.getByText("Couldn't load your tab. Please try again.")).toBeVisible();

    await page.unroute(ME);
    await page.route(ME, async (route: Route) => route.fulfill({ status: 200, json: MY_VISIT }));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Total (VAT incl.): ₾0.00")).toBeVisible();
  });
});
