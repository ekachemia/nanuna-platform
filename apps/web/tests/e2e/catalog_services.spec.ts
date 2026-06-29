import { expect, test } from "@playwright/test";

/**
 * Service catalog (reception_admin/admin) — us_service_catalog AC-1 (create), AC-2
 * (edit), AC-3 (deactivate, soft + confirm), AC-4 (filter excludes inactive from the
 * active view), AC-5 (reactivate), EDGE-1 (category select offers only the enum),
 * EDGE-2 (non-positive price rejected) — behavior-over-snapshot. Stubs the merged
 * backend scheduling endpoints via page.route. Covers the required UI states
 * (loading→list, empty, error+retry) and the 403→/403 redirect (never paints data).
 *
 * priceGel on the wire is TETRI (integer minor units); the operator works in GEL, so
 * the tests assert ₾ display (5000 → ₾50.00) and that a typed GEL price is sent ×100.
 */

const LIST = (u: URL) => u.pathname === "/v1/scheduling/services" && u.searchParams.has("status");
const COLLECTION = (u: URL) => u.pathname === "/v1/scheduling/services";
const ITEM = (u: URL) => /\/v1\/scheduling\/services\/[^/]+$/.test(u.pathname);
const ACTIVATE = (u: URL) => /\/v1\/scheduling\/services\/[^/]+\/activate$/.test(u.pathname);

const HAIRCUT = {
  id: "s1",
  name: "Haircut",
  category: "hair",
  defaultDurationMin: 45,
  priceGel: 5000, // ₾50.00
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};
const INACTIVE = { ...HAIRCUT, id: "s2", name: "Old Facial", category: "facial", active: false };

test.describe("/console/catalog/services", () => {
  test("ac3_list_shows_services_with_category_duration_price_status", async ({ page }) => {
    await page.route(LIST, async (route) => route.fulfill({ json: { services: [HAIRCUT] } }));
    await page.goto("/console/catalog/services");

    await expect(page.getByRole("heading", { name: "Service catalog", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Haircut", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Hair", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "45 min", exact: true })).toBeVisible();
    // Money shown as ₾ (tetri 5000 → ₾50.00).
    await expect(page.getByRole("cell", { name: "₾50.00", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add service" })).toHaveAttribute(
      "href",
      "/console/catalog/services/new",
    );
  });

  test("empty_state_when_no_services", async ({ page }) => {
    await page.route(LIST, async (route) => route.fulfill({ json: { services: [] } }));
    await page.goto("/console/catalog/services");
    await expect(page.getByText("No services yet. Add the first one.")).toBeVisible();
  });

  test("error_state_offers_retry_then_recovers", async ({ page }) => {
    await page.route(LIST, async (route) => route.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/console/catalog/services");
    await expect(page.getByText("Couldn't load services. Please try again.")).toBeVisible();

    await page.unroute(LIST);
    await page.route(LIST, async (route) => route.fulfill({ json: { services: [HAIRCUT] } }));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("cell", { name: "Haircut", exact: true })).toBeVisible();
  });

  test("ac4_filter_inactive_requests_inactive_set_and_excludes_active", async ({ page }) => {
    await page.route(LIST, async (route, request) => {
      const status = new URL(request.url()).searchParams.get("status");
      if (status === "inactive") return route.fulfill({ json: { services: [INACTIVE] } });
      return route.fulfill({ json: { services: [HAIRCUT] } });
    });
    await page.goto("/console/catalog/services");
    await expect(page.getByRole("cell", { name: "Haircut", exact: true })).toBeVisible();

    await page.getByLabel("Filter by status").selectOption("inactive");
    // The inactive view shows the inactive service and NOT the active one (AC-4).
    await expect(page.getByRole("cell", { name: "Old Facial", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Haircut", exact: true })).toHaveCount(0);
  });

  test("ac3_deactivate_confirms_then_soft_deletes_and_reloads", async ({ page }) => {
    let deleteCalled = false;
    await page.route(LIST, async (route) => {
      // After the DELETE, the active list no longer includes the service.
      const services = deleteCalled ? [] : [HAIRCUT];
      return route.fulfill({ json: { services } });
    });
    await page.route(ITEM, async (route) => {
      if (route.request().method() === "DELETE") {
        deleteCalled = true;
        return route.fulfill({ json: { ...HAIRCUT, active: false } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/services");
    await page.getByRole("button", { name: "Deactivate: Haircut" }).click();
    // Confirmation dialog warns it is not a hard delete (D-1).
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Deactivate this service?")).toBeVisible();
    await expect(dialog.getByText(/past bookings are kept/i)).toBeVisible();
    await dialog.getByRole("button", { name: "Yes, deactivate" }).click();

    await expect(page.getByText("No services yet. Add the first one.")).toBeVisible();
    expect(deleteCalled).toBe(true);
  });

  test("ac5_reactivate_posts_activate_and_reloads", async ({ page }) => {
    let activateCalled = false;
    await page.route(LIST, async (route) => {
      return route.fulfill({ json: { services: [activateCalled ? { ...INACTIVE, active: true } : INACTIVE] } });
    });
    await page.route(ACTIVATE, async (route) => {
      activateCalled = true;
      return route.fulfill({ json: { ...INACTIVE, active: true } });
    });

    await page.goto("/console/catalog/services");
    await page.getByLabel("Filter by status").selectOption("all");
    await page.getByRole("button", { name: "Reactivate: Old Facial" }).click();
    await expect.poll(() => activateCalled).toBe(true);
  });

  test("ac3_non_operator_403_redirects_and_never_paints_catalog", async ({ page }) => {
    await page.route(LIST, async (route) => route.fulfill({ status: 403, json: { status: "forbidden" } }));
    await page.goto("/console/catalog/services");
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Haircut")).toHaveCount(0);
  });
});

test.describe("/console/catalog/services/new", () => {
  test("ac1_creates_service_sending_price_in_tetri", async ({ page }) => {
    let postBody: Record<string, unknown> | null = null;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { ...HAIRCUT, id: "new1" } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/services/new");
    await page.getByLabel("Name").fill("Haircut");
    await page.getByLabel("Category").selectOption("hair");
    await page.getByLabel(/Default duration/).fill("45");
    await page.getByLabel(/Price/).fill("50");
    await page.getByRole("button", { name: "Create service" }).click();

    await expect(page.getByText("Service created")).toBeVisible();
    // GEL 50 sent as 5000 tetri (×100), VAT-inclusive (§M+1).
    expect(postBody).toEqual({ name: "Haircut", category: "hair", defaultDurationMin: 45, priceGel: 5000 });
  });

  test("edge2_non_positive_price_is_rejected_client_side_no_request", async ({ page }) => {
    let posted = false;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 201, json: HAIRCUT });
    });
    await page.goto("/console/catalog/services/new");
    await page.getByLabel("Name").fill("Bad");
    await page.getByLabel("Category").selectOption("hair");
    await page.getByLabel(/Default duration/).fill("30");
    await page.getByLabel(/Price/).fill("0");
    await page.getByRole("button", { name: "Create service" }).click();

    await expect(page.getByText("Enter a price greater than zero (max 2 decimals).")).toBeVisible();
    expect(posted).toBe(false); // no network call — blocked at the client guard
  });

  test("edge1_category_select_offers_only_the_four_enum_values", async ({ page }) => {
    await page.goto("/console/catalog/services/new");
    const opts = page.getByLabel("Category").locator("option");
    // Placeholder + the four valid categories — invalid is unselectable (EDGE-1).
    await expect(opts).toHaveCount(5);
    const values = await opts.evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(values).toEqual(["", "hair", "nail", "facial", "wellness"]);
  });
});

test.describe("/console/catalog/services/:id/edit", () => {
  test("ac2_seeds_from_catalog_and_patches_with_tetri_price", async ({ page }) => {
    let patchBody: Record<string, unknown> | null = null;
    await page.route(LIST, async (route) => route.fulfill({ json: { services: [HAIRCUT] } }));
    await page.route(ITEM, async (route) => {
      if (route.request().method() === "PATCH") {
        patchBody = route.request().postDataJSON();
        return route.fulfill({ json: { ...HAIRCUT, priceGel: 6000 } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/services/s1/edit");
    // Seeded from the catalog: name + GEL price (5000 tetri → "50").
    await expect(page.getByLabel("Name")).toHaveValue("Haircut");
    await expect(page.getByLabel(/Price/)).toHaveValue("50");
    // EDGE-4 / D-2 note present.
    await expect(page.getByText(/does not re-price bookings/i)).toBeVisible();

    await page.getByLabel(/Price/).fill("60");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Service updated")).toBeVisible();
    expect(patchBody).toEqual({ name: "Haircut", category: "hair", defaultDurationMin: 45, priceGel: 6000 });
  });

  test("not_found_when_service_id_absent_from_catalog", async ({ page }) => {
    await page.route(LIST, async (route) => route.fulfill({ json: { services: [HAIRCUT] } }));
    await page.goto("/console/catalog/services/ghost/edit");
    await expect(page.getByText("This service could no longer be found.")).toBeVisible();
  });
});
