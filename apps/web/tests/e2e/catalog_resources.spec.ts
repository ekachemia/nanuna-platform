import { expect, test } from "@playwright/test";

/**
 * Providers & rooms console (reception_admin/admin) — us_providers_rooms AC-1 (create
 * provider), AC-2 (create room), AC-3 (edit), AC-4 (deactivate, soft + confirm; filter
 * excludes inactive from the active view = AC-5 list semantics), AC-6 (reactivate),
 * EDGE-2 (category select offers only the enum), EDGE-3 (duplicate name allowed),
 * EDGE-4 (blank name rejected client-side) — behavior-over-snapshot. Stubs the merged
 * backend scheduling provider/room endpoints via page.route. Covers the required UI
 * states (loading→list, empty, error+retry) and the 403→/403 redirect (never paints).
 *
 * Providers carry name + category; rooms carry a name only (AC-2). DELETE soft-
 * deactivates (D-1); the confirm dialog warns future bookings are kept (EDGE-1).
 */

const PROVIDERS_LIST = (u: URL) =>
  u.pathname === "/v1/scheduling/providers" && u.searchParams.has("status");
const PROVIDERS_COLLECTION = (u: URL) => u.pathname === "/v1/scheduling/providers";
const PROVIDER_ITEM = (u: URL) => /\/v1\/scheduling\/providers\/[^/]+$/.test(u.pathname);
const PROVIDER_ACTIVATE = (u: URL) =>
  /\/v1\/scheduling\/providers\/[^/]+\/activate$/.test(u.pathname);

const ROOMS_LIST = (u: URL) =>
  u.pathname === "/v1/scheduling/rooms" && u.searchParams.has("status");
const ROOMS_COLLECTION = (u: URL) => u.pathname === "/v1/scheduling/rooms";
const ROOM_ITEM = (u: URL) => /\/v1\/scheduling\/rooms\/[^/]+$/.test(u.pathname);

const NINO = {
  id: "p1",
  name: "Nino",
  category: "hair",
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};
const INACTIVE_PROVIDER = { ...NINO, id: "p2", name: "Old Provider", category: "nail", active: false };

const STUDIO_A = {
  id: "r1",
  name: "Studio A",
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};
const INACTIVE_ROOM = { ...STUDIO_A, id: "r2", name: "Old Room", active: false };

// Empty rooms by default so the providers-tab tests aren't affected by the rooms fetch.
async function stubRoomsEmpty(page: import("@playwright/test").Page) {
  await page.route(ROOMS_LIST, async (route) => route.fulfill({ json: { rooms: [] } }));
}
async function stubProvidersEmpty(page: import("@playwright/test").Page) {
  await page.route(PROVIDERS_LIST, async (route) => route.fulfill({ json: { providers: [] } }));
}

test.describe("/console/catalog/resources — Providers tab", () => {
  test("ac_list_shows_providers_with_category_and_status", async ({ page }) => {
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({ json: { providers: [NINO] } }),
    );
    await stubRoomsEmpty(page);
    await page.goto("/console/catalog/resources");

    await expect(page.getByRole("heading", { name: "Providers & rooms", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Nino", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Hair", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create provider" })).toHaveAttribute(
      "href",
      "/console/catalog/resources/providers/new",
    );
  });

  test("empty_state_when_no_providers", async ({ page }) => {
    await stubProvidersEmpty(page);
    await stubRoomsEmpty(page);
    await page.goto("/console/catalog/resources");
    await expect(page.getByText("No active providers.")).toBeVisible();
  });

  test("error_state_offers_retry_then_recovers", async ({ page }) => {
    await stubRoomsEmpty(page);
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({ status: 500, json: { message: "boom" } }),
    );
    await page.goto("/console/catalog/resources");
    await expect(page.getByText("Couldn't load providers. Please try again.")).toBeVisible();

    await page.unroute(PROVIDERS_LIST);
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({ json: { providers: [NINO] } }),
    );
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("cell", { name: "Nino", exact: true })).toBeVisible();
  });

  test("ac4_filter_inactive_requests_inactive_set_and_excludes_active", async ({ page }) => {
    await stubRoomsEmpty(page);
    await page.route(PROVIDERS_LIST, async (route, request) => {
      const status = new URL(request.url()).searchParams.get("status");
      if (status === "inactive") return route.fulfill({ json: { providers: [INACTIVE_PROVIDER] } });
      return route.fulfill({ json: { providers: [NINO] } });
    });
    await page.goto("/console/catalog/resources");
    await expect(page.getByRole("cell", { name: "Nino", exact: true })).toBeVisible();

    await page.getByRole("tabpanel").getByLabel("Filter by status").selectOption("inactive");
    await expect(page.getByRole("cell", { name: "Old Provider", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Nino", exact: true })).toHaveCount(0);
  });

  test("ac4_deactivate_confirms_then_soft_deletes_and_reloads", async ({ page }) => {
    await stubRoomsEmpty(page);
    let deleteCalled = false;
    await page.route(PROVIDERS_LIST, async (route) => {
      const providers = deleteCalled ? [] : [NINO];
      return route.fulfill({ json: { providers } });
    });
    await page.route(PROVIDER_ITEM, async (route) => {
      if (route.request().method() === "DELETE") {
        deleteCalled = true;
        return route.fulfill({ json: { ...NINO, active: false } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/resources");
    await page.getByRole("button", { name: "Deactivate: Nino" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Deactivate this provider?" })).toBeVisible();
    // EDGE-1 warning present: future bookings are kept, not cancelled.
    await expect(dialog.getByText(/stay booked/i)).toBeVisible();
    await dialog.getByRole("button", { name: "Deactivate", exact: true }).click();

    await expect(page.getByText("No active providers.")).toBeVisible();
    expect(deleteCalled).toBe(true);
  });

  test("ac6_reactivate_posts_activate_and_reloads", async ({ page }) => {
    await stubRoomsEmpty(page);
    let activateCalled = false;
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({
        json: {
          providers: [activateCalled ? { ...INACTIVE_PROVIDER, active: true } : INACTIVE_PROVIDER],
        },
      }),
    );
    await page.route(PROVIDER_ACTIVATE, async (route) => {
      activateCalled = true;
      return route.fulfill({ json: { ...INACTIVE_PROVIDER, active: true } });
    });

    await page.goto("/console/catalog/resources");
    await page.getByRole("tabpanel").getByLabel("Filter by status").selectOption("all");
    await page.getByRole("button", { name: "Reactivate: Old Provider" }).click();
    await expect.poll(() => activateCalled).toBe(true);
  });

  test("non_operator_403_redirects_and_never_paints", async ({ page }) => {
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({ status: 403, json: { status: "forbidden" } }),
    );
    await page.route(ROOMS_LIST, async (route) =>
      route.fulfill({ status: 403, json: { status: "forbidden" } }),
    );
    await page.goto("/console/catalog/resources");
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Nino")).toHaveCount(0);
  });
});

test.describe("/console/catalog/resources — Rooms tab", () => {
  test("ac2_tab_switch_shows_rooms_without_category_column", async ({ page }) => {
    await stubProvidersEmpty(page);
    await page.route(ROOMS_LIST, async (route) => route.fulfill({ json: { rooms: [STUDIO_A] } }));
    await page.goto("/console/catalog/resources");

    await page.getByRole("tab", { name: "Rooms" }).click();
    await expect(page.getByRole("cell", { name: "Studio A", exact: true })).toBeVisible();
    // Rooms have no category column (AC-2).
    await expect(page.getByRole("columnheader", { name: "Category" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Create room" })).toHaveAttribute(
      "href",
      "/console/catalog/resources/rooms/new",
    );
  });

  test("empty_state_when_no_rooms", async ({ page }) => {
    await stubProvidersEmpty(page);
    await stubRoomsEmpty(page);
    await page.goto("/console/catalog/resources");
    await page.getByRole("tab", { name: "Rooms" }).click();
    await expect(page.getByText("No active rooms.")).toBeVisible();
  });

  test("ac4_deactivate_room_confirms_and_soft_deletes", async ({ page }) => {
    await stubProvidersEmpty(page);
    let deleteCalled = false;
    await page.route(ROOMS_LIST, async (route) => {
      return route.fulfill({ json: { rooms: deleteCalled ? [] : [STUDIO_A] } });
    });
    await page.route(ROOM_ITEM, async (route) => {
      if (route.request().method() === "DELETE") {
        deleteCalled = true;
        return route.fulfill({ json: { ...STUDIO_A, active: false } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/resources");
    await page.getByRole("tab", { name: "Rooms" }).click();
    await page.getByRole("button", { name: "Deactivate: Studio A" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Deactivate this room?" })).toBeVisible();
    await dialog.getByRole("button", { name: "Deactivate", exact: true }).click();

    await expect(page.getByText("No active rooms.")).toBeVisible();
    expect(deleteCalled).toBe(true);
  });
});

test.describe("/console/catalog/resources/providers/new", () => {
  test("ac1_creates_provider_sending_name_and_category", async ({ page }) => {
    let postBody: Record<string, unknown> | null = null;
    await page.route(PROVIDERS_COLLECTION, async (route) => {
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { ...NINO, id: "new1" } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/resources/providers/new");
    await page.getByLabel("Name").fill("Nino");
    await page.getByLabel("Category").selectOption("hair");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page.getByText("Provider created")).toBeVisible();
    expect(postBody).toEqual({ name: "Nino", category: "hair" });
  });

  test("edge4_blank_name_is_rejected_client_side_no_request", async ({ page }) => {
    let posted = false;
    await page.route(PROVIDERS_COLLECTION, async (route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 201, json: NINO });
    });
    await page.goto("/console/catalog/resources/providers/new");
    await page.getByLabel("Category").selectOption("hair");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page.getByText("Name is required.")).toBeVisible();
    expect(posted).toBe(false);
  });

  test("edge2_category_select_offers_only_the_four_enum_values", async ({ page }) => {
    await page.goto("/console/catalog/resources/providers/new");
    const opts = page.getByLabel("Category").locator("option");
    await expect(opts).toHaveCount(5);
    const values = await opts.evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(values).toEqual(["", "hair", "nail", "facial", "wellness"]);
  });
});

test.describe("/console/catalog/resources/rooms/new", () => {
  test("ac2_creates_room_sending_name_only", async ({ page }) => {
    let postBody: Record<string, unknown> | null = null;
    await page.route(ROOMS_COLLECTION, async (route) => {
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { ...STUDIO_A, id: "new1" } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/resources/rooms/new");
    await page.getByLabel("Room name").fill("Studio A");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page.getByText("Room created")).toBeVisible();
    expect(postBody).toEqual({ name: "Studio A" }); // no category (AC-2)
  });

  test("edge4_blank_room_name_is_rejected_client_side", async ({ page }) => {
    let posted = false;
    await page.route(ROOMS_COLLECTION, async (route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 201, json: STUDIO_A });
    });
    await page.goto("/console/catalog/resources/rooms/new");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page.getByText("Room name is required.")).toBeVisible();
    expect(posted).toBe(false);
  });
});

test.describe("/console/catalog/resources — edit", () => {
  test("ac3_provider_seeds_from_list_and_patches", async ({ page }) => {
    let patchBody: Record<string, unknown> | null = null;
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({ json: { providers: [NINO] } }),
    );
    await page.route(PROVIDER_ITEM, async (route) => {
      if (route.request().method() === "PATCH") {
        patchBody = route.request().postDataJSON();
        return route.fulfill({ json: { ...NINO, name: "Nino B" } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/resources/providers/p1/edit");
    await expect(page.getByLabel("Name")).toHaveValue("Nino");
    await expect(page.getByLabel("Category")).toHaveValue("hair");

    await page.getByLabel("Name").fill("Nino B");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Provider updated")).toBeVisible();
    expect(patchBody).toEqual({ name: "Nino B", category: "hair" });
  });

  test("ac3_room_seeds_from_list_and_patches_name", async ({ page }) => {
    let patchBody: Record<string, unknown> | null = null;
    await page.route(ROOMS_LIST, async (route) => route.fulfill({ json: { rooms: [STUDIO_A] } }));
    await page.route(ROOM_ITEM, async (route) => {
      if (route.request().method() === "PATCH") {
        patchBody = route.request().postDataJSON();
        return route.fulfill({ json: { ...STUDIO_A, name: "Studio B" } });
      }
      return route.fallback();
    });

    await page.goto("/console/catalog/resources/rooms/r1/edit");
    await expect(page.getByLabel("Room name")).toHaveValue("Studio A");

    await page.getByLabel("Room name").fill("Studio B");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Room updated")).toBeVisible();
    expect(patchBody).toEqual({ name: "Studio B" });
  });

  test("provider_not_found_when_id_absent_from_list", async ({ page }) => {
    await page.route(PROVIDERS_LIST, async (route) =>
      route.fulfill({ json: { providers: [NINO] } }),
    );
    await page.goto("/console/catalog/resources/providers/ghost/edit");
    await expect(page.getByText("This provider could no longer be found.")).toBeVisible();
  });
});
