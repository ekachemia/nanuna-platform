import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Post charges to the tab (reception_admin/admin) — us_post_charges:
 *   AC-1   post an active café/retail item → new row on the tab, total ticks up, confirmation
 *   AC-1   quantity multiplies the live line-amount preview (price × qty)
 *   EDGE-2 posting the same café item twice is allowed → two rows (reception posts NOT de-duped)
 *   EDGE-3 posting to a visit that closed under the operator → "visit closed" notice, no row
 *   EDGE-4 posting a deactivated item → "no longer available" notice, no row
 *   states loading / empty (no active items → link to Catalog) / error+retry on the tab load
 *   AC-4   a non-operator (403) is redirected to /403 and no tab is painted
 * behavior-over-snapshot; stubs the MERGED backend billing endpoints via page.route.
 *
 * The tab is reached through the real open flow (Today → Open visit) which writes the visit
 * handoff, matching us_open_visit — this story adds NO GET-visit-by-id. Money on the wire is
 * TETRI; the operator sees ₾ (850 → ₾8.50). The price is snapshotted server-side (D-3) — the
 * POST body carries only { catalogItemId, quantity }, never a price.
 */

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";
const VISIT_ID = "v-tab";

const OPEN_VISIT = {
  id: VISIT_ID,
  motherId: MOTHER_ID,
  status: "open",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 0,
};

const LATTE = {
  id: "c1",
  kind: "cafe",
  name: "Latte",
  priceGel: 850, // ₾8.50
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};

const cafeLine = (over: Partial<Record<string, unknown>> = {}) => ({
  id: "li-new",
  visitId: VISIT_ID,
  type: "cafe",
  sourceRef: LATTE.id,
  description: LATTE.name,
  quantity: 1,
  amountGel: 850,
  voidedAt: null,
  voidedBy: null,
  createdAt: "2026-07-02T10:05:00Z",
  ...over,
});

const isVisits = (u: URL) => u.pathname === "/v1/billing/visits";
const isCatalog = (u: URL) => u.pathname === "/v1/billing/catalog-items";
const isLineItems = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/line-items`;

/** Stub the open flow so navigating from Today lands on the open Visit Tab. */
async function stubOpen(page: Page): Promise<void> {
  await page.route(isVisits, async (route: Route) => {
    if (route.request().method() === "POST")
      return route.fulfill({ status: 201, json: { visit: OPEN_VISIT, created: true } });
    return route.fallback();
  });
}

/** Drive the real open flow → land on the tab. */
async function landOnTab(page: Page): Promise<void> {
  await page.goto("/console/today");
  await page.getByLabel("Mother ID").fill(MOTHER_ID);
  await page.getByRole("button", { name: "Open visit" }).click();
  await expect(page).toHaveURL(new RegExp(`/console/visits/${VISIT_ID}$`));
}

test.describe("/console/visits/:id — post charges", () => {
  test("ac1_post_cafe_charge_adds_row_ticks_total_and_confirms", async ({ page }) => {
    let postBody: Record<string, unknown> | null = null;
    let posted = false;
    await stubOpen(page);
    await page.route(isCatalog, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: posted ? [cafeLine()] : [] });
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        posted = true;
        return route.fulfill({ status: 201, json: cafeLine() });
      }
      return route.fallback();
    });

    await landOnTab(page);
    // Empty open tab first (no charges yet), total ₾0.00.
    await expect(page.getByText(/No charges yet/)).toBeVisible();
    await expect(page.getByText("₾0.00")).toBeVisible();

    await page.getByRole("button", { name: "Post café / retail charge" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Post café / retail charge" })).toBeVisible();
    // Pick the active item, then post.
    await dialog.getByRole("button", { name: /Latte/ }).click();
    await dialog.getByRole("button", { name: "Post charge" }).click();

    // The new row appears on the tab with its type badge + amount; the total ticks up.
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Café", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₾8.50", exact: true })).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾8.50")).toBeVisible();
    // The price is snapshotted server-side — the body carries only the item + qty (D-3).
    expect(postBody).toEqual({ catalogItemId: "c1", quantity: 1 });
  });

  test("ac1_quantity_multiplies_line_amount_preview", async ({ page }) => {
    await stubOpen(page);
    await page.route(isCatalog, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [] });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Post café / retail charge" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Latte/ }).click();
    // qty 3 → ₾8.50 × 3 = ₾25.50 preview (display-only; backend snapshots the real amount).
    await dialog.getByLabel("Qty").fill("3");
    await expect(dialog.getByText("Charge amount: ₾25.50")).toBeVisible();
  });

  test("edge2_same_cafe_item_twice_allowed_two_rows", async ({ page }) => {
    // Reception posts are explicit operator actions — NOT de-duped (two coffees) (EDGE-2).
    let count = 0;
    await stubOpen(page);
    await page.route(isCatalog, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [] }); // first load empty
      if (route.request().method() === "POST") {
        count += 1;
        return route.fulfill({ status: 201, json: cafeLine({ id: `li-${count}` }) });
      }
      return route.fallback();
    });

    await landOnTab(page);
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "Post café / retail charge" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: /Latte/ }).click();
      await dialog.getByRole("button", { name: "Post charge" }).click();
      await expect(dialog).toHaveCount(0); // picker closed on success
    }
    // Both posts landed — two Latte rows on the tab; total ₾17.00.
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toHaveCount(2);
    await expect(page.getByText("Total (VAT incl.): ₾17.00")).toBeVisible();
    expect(count).toBe(2);
  });

  test("edge3_post_to_closed_visit_shows_visit_closed_notice_no_row", async ({ page }) => {
    await stubOpen(page);
    await page.route(isCatalog, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [] });
      if (route.request().method() === "POST")
        return route.fulfill({ status: 409, json: { status: "visit_not_open" } });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Post café / retail charge" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Latte/ }).click();
    await dialog.getByRole("button", { name: "Post charge" }).click();

    // EDGE-3 notice inside the picker; no row added; post-close corrections are refunds.
    await expect(
      dialog.getByText(
        "This visit is closed — charges can no longer be posted. Post-close corrections are refunds.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toHaveCount(0);
  });

  test("edge4_deactivated_item_shows_no_longer_available_no_row", async ({ page }) => {
    await stubOpen(page);
    await page.route(isCatalog, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [LATTE] } });
      return route.fallback();
    });
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [] });
      if (route.request().method() === "POST")
        return route.fulfill({ status: 409, json: { status: "item_unavailable" } });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Post café / retail charge" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Latte/ }).click();
    await dialog.getByRole("button", { name: "Post charge" }).click();

    await expect(dialog.getByText("That item is no longer available.")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toHaveCount(0);
  });

  test("picker_empty_when_no_active_items_links_to_catalog", async ({ page }) => {
    await stubOpen(page);
    await page.route(isCatalog, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { catalogItems: [] } });
      return route.fallback();
    });
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [] });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Post café / retail charge" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("No active café or retail items. Add items in Catalog.")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Go to Catalog" })).toHaveAttribute(
      "href",
      "/console/catalog/cafe-retail",
    );
  });

  test("tab_line_items_error_offers_retry_then_recovers", async ({ page }) => {
    let fail = true;
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") {
        if (fail) return route.fulfill({ status: 500, json: { message: "boom" } });
        return route.fulfill({ json: [cafeLine()] });
      }
      return route.fallback();
    });

    await landOnTab(page);
    await expect(page.getByText("Couldn't load charges. Please try again.")).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
  });

  test("ac4_non_operator_403_on_line_items_redirects_and_never_paints", async ({ page }) => {
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      return route.fallback();
    });

    await landOnTab(page);
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByRole("cell", { name: "Latte" })).toHaveCount(0);
  });

  test("event_driven_service_and_childcare_rows_render_with_no_operator_ui", async ({ page }) => {
    // AC-2/AC-3 + D-2: service (booking.done) and childcare (custody.released) line items arrive
    // via the backend event seam and simply appear in the GET list — no operator post UI. All four
    // types accrue to the one tab, distinguished by the type badge (§1).
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: [
            cafeLine({ id: "l1", type: "service", description: "Massage", amountGel: 5000, sourceRef: "b1" }),
            cafeLine({ id: "l2", type: "childcare", description: "Childcare 45 min", amountGel: 1200, sourceRef: "cust1" }),
          ],
        });
      return route.fallback();
    });

    await landOnTab(page);
    await expect(page.getByRole("cell", { name: "Service", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Childcare", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₾50.00", exact: true })).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾0.00")).toBeVisible(); // header total from handoff (0 at open)
  });
});
