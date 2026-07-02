import { expect, test } from "@playwright/test";

/**
 * Café/retail catalog (reception_admin/admin) — us_cafe_retail_catalog AC-1 (create),
 * AC-2 (edit, non-retroactive note), AC-3 (deactivate, soft + confirm), AC-4 (filter —
 * the Active view mirrors the post-charge picker), EDGE-2 (reactivate), EDGE-4 (kind
 * select offers only cafe/retail; non-positive price rejected client-side) —
 * behavior-over-snapshot. Stubs the merged backend billing catalog endpoints via
 * page.route. Covers the required UI states (loading→list, empty, error+retry) and the
 * 403→/403 redirect (never paints data).
 *
 * priceGel on the wire is TETRI (integer minor units); the operator works in GEL, so the
 * tests assert ₾ display (850 → ₾8.50) and that a typed GEL price is sent ×100. Removal
 * is a soft PATCH { active: false } — there is NO DELETE (D-2).
 */

const COLLECTION = (u: URL) => u.pathname === "/v1/billing/catalog-items";
const ITEM = (u: URL) => /\/v1\/billing\/catalog-items\/[^/]+$/.test(u.pathname);

const LATTE = {
  id: "c1",
  kind: "cafe",
  name: "Latte",
  priceGel: 850, // ₾8.50
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};
const MUG = {
  id: "c2",
  kind: "retail",
  name: "Branded Mug",
  priceGel: 2000,
  active: false,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};

test.describe("/console/catalog/cafe-retail", () => {
  test("ac4_list_shows_items_with_kind_price_status", async ({ page }) => {
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail");

    await expect(page.getByRole("heading", { name: "Café & Retail items", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Café", exact: true })).toBeVisible();
    // Money shown as ₾ (tetri 850 → ₾8.50).
    await expect(page.getByRole("cell", { name: "₾8.50", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "New item" })).toHaveAttribute(
      "href",
      "/console/catalog/cafe-retail/new",
    );
  });

  test("ac4_active_view_requests_active_true", async ({ page }) => {
    let firstUrl: string | null = null;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET") {
        if (firstUrl === null) firstUrl = route.request().url();
        return route.fulfill({ json: { catalogItems: [LATTE] } });
      }
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail");
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
    // The default view is Active → the picker-parity query (?active=true).
    expect(firstUrl).toContain("active=true");
  });

  test("empty_state_when_no_items", async ({ page }) => {
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [] } });
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail");
    await expect(
      page.getByText("No café or retail items yet. Add one to start posting charges."),
    ).toBeVisible();
  });

  test("error_state_offers_retry_then_recovers", async ({ page }) => {
    let fail = true;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET") {
        if (fail) return route.fulfill({ status: 500, json: { message: "boom" } });
        return route.fulfill({ json: { catalogItems: [LATTE] } });
      }
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail");
    await expect(page.getByText("Couldn't load items. Please try again.")).toBeVisible();

    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
  });

  test("ac4_filter_inactive_requests_inactive_set_and_excludes_active", async ({ page }) => {
    await page.route(COLLECTION, async (route, request) => {
      if (route.request().method() !== "GET") return route.fallback();
      const active = new URL(request.url()).searchParams.get("active");
      if (active === "false") return route.fulfill({ json: { catalogItems: [MUG] } });
      return route.fulfill({ json: { catalogItems: [LATTE] } });
    });
    await page.goto("/console/catalog/cafe-retail");
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();

    await page.getByLabel("Filter by status").selectOption("inactive");
    await expect(page.getByRole("cell", { name: "Branded Mug", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toHaveCount(0);
  });

  test("ac3_deactivate_confirms_then_soft_patches_active_false_and_reloads", async ({ page }) => {
    let deactivated = false;
    let patchBody: Record<string, unknown> | null = null;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { catalogItems: deactivated ? [] : [LATTE] } });
      return route.fallback();
    });
    await page.route(ITEM, async (route) => {
      if (route.request().method() === "PATCH") {
        patchBody = route.request().postDataJSON();
        deactivated = true;
        return route.fulfill({ json: { ...LATTE, active: false } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/cafe-retail");
    await page.getByRole("button", { name: "Deactivate: Latte" }).click();
    // Confirmation dialog warns it is not a hard delete (D-2, EDGE-1).
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Deactivate this item?")).toBeVisible();
    await expect(dialog.getByText(/not deleted/i)).toBeVisible();
    await dialog.getByRole("button", { name: "Deactivate", exact: true }).click();

    await expect(
      page.getByText("No café or retail items yet. Add one to start posting charges."),
    ).toBeVisible();
    // Soft removal is a PATCH { active: false } — never a DELETE (D-2).
    expect(patchBody).toEqual({ active: false });
  });

  test("edge2_reactivate_patches_active_true_and_reloads", async ({ page }) => {
    let reactivated = false;
    let patchBody: Record<string, unknown> | null = null;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({
        json: { catalogItems: [reactivated ? { ...MUG, active: true } : MUG] },
      });
    });
    await page.route(ITEM, async (route) => {
      if (route.request().method() === "PATCH") {
        patchBody = route.request().postDataJSON();
        reactivated = true;
        return route.fulfill({ json: { ...MUG, active: true } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/cafe-retail");
    await page.getByLabel("Filter by status").selectOption("all");
    await page.getByRole("button", { name: "Reactivate: Branded Mug" }).click();
    await expect.poll(() => reactivated).toBe(true);
    expect(patchBody).toEqual({ active: true });
  });

  test("ac4_non_operator_403_redirects_and_never_paints_catalog", async ({ page }) => {
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail");
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Latte")).toHaveCount(0);
  });
});

test.describe("/console/catalog/cafe-retail/new", () => {
  test("ac1_creates_item_sending_price_in_tetri", async ({ page }) => {
    let postBody: Record<string, unknown> | null = null;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { ...LATTE, id: "new1" } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/cafe-retail/new");
    await page.getByLabel("Kind").selectOption("cafe");
    await page.getByLabel("Name").fill("Latte");
    await page.getByLabel(/Price/).fill("8.50");
    await page.getByRole("button", { name: "Save item" }).click();

    await expect(page.getByText("Item created")).toBeVisible();
    // GEL 8.50 sent as 850 tetri (×100), VAT-inclusive (§M+1).
    expect(postBody).toEqual({ kind: "cafe", name: "Latte", priceGel: 850 });
  });

  test("edge4_non_positive_price_is_rejected_client_side_no_request", async ({ page }) => {
    let posted = false;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 201, json: LATTE });
    });
    await page.goto("/console/catalog/cafe-retail/new");
    await page.getByLabel("Kind").selectOption("cafe");
    await page.getByLabel("Name").fill("Bad");
    await page.getByLabel(/Price/).fill("0");
    await page.getByRole("button", { name: "Save item" }).click();

    await expect(page.getByText("Enter a price greater than 0 (max 2 decimals).")).toBeVisible();
    expect(posted).toBe(false); // no network call — blocked at the client guard
  });

  test("edge4_kind_select_offers_only_cafe_and_retail", async ({ page }) => {
    await page.goto("/console/catalog/cafe-retail/new");
    const opts = page.getByLabel("Kind").locator("option");
    // Placeholder + the two valid kinds — invalid is unselectable (EDGE-4).
    await expect(opts).toHaveCount(3);
    const values = await opts.evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(values).toEqual(["", "cafe", "retail"]);
  });
});

test.describe("/console/catalog/cafe-retail/:id/edit", () => {
  test("ac2_seeds_from_catalog_patches_name_price_only_and_shows_no_repricing_note", async ({
    page,
  }) => {
    let patchBody: Record<string, unknown> | null = null;
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.route(ITEM, async (route) => {
      if (route.request().method() === "PATCH") {
        patchBody = route.request().postDataJSON();
        return route.fulfill({ json: { ...LATTE, priceGel: 900 } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/cafe-retail/c1/edit");
    // Seeded from the catalog: name + GEL price (850 tetri → "8.5").
    await expect(page.getByLabel("Name")).toHaveValue("Latte");
    await expect(page.getByLabel(/Price/)).toHaveValue("8.5");
    // EDGE-3 / D-3 non-retroactive note present.
    await expect(page.getByText(/future charges only/i)).toBeVisible();

    await page.getByLabel(/Price/).fill("9");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Item updated")).toBeVisible();
    // Only content fields — never `active` or `kind` (AC-2).
    expect(patchBody).toEqual({ name: "Latte", priceGel: 900 });
  });

  test("not_found_when_item_id_absent_from_catalog", async ({ page }) => {
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail/ghost/edit");
    await expect(page.getByText("This item could no longer be found.")).toBeVisible();
  });

  // Verify-added (fe gap): kind is immutable on edit — the backend PATCH accepts only
  // name/price, so the Kind select must be disabled and seeded to the item's kind. Guards
  // the tech.md invariant "kind fixed on edit; field shown disabled" (kindDisabled prop),
  // which the diff implements but no test asserted.
  test("verify_kind_select_is_disabled_and_seeded_on_edit", async ({ page }) => {
    await page.route(COLLECTION, async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.goto("/console/catalog/cafe-retail/c1/edit");
    const kind = page.getByLabel("Kind");
    await expect(kind).toBeVisible();
    await expect(kind).toBeDisabled(); // immutable — cannot be changed on edit
    await expect(kind).toHaveValue("cafe"); // seeded from the item
  });
});
