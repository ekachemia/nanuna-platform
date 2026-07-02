import { expect, test, type Route } from "@playwright/test";

/**
 * Open the single visit on arrival (reception_admin/admin) — us_open_visit:
 *   AC-1  open a new visit → land on the empty Visit Tab, status Open, Total ₾0.00 (EDGE-4)
 *   AC-2  re-open an already-open visit → land on the SAME tab + neutral already-open banner (D-3)
 *   AC-4  a non-operator (403) is redirected to /403 and no visit is painted
 *   EDGE-1 double-click fires the open only ONCE (single-submit guard; the DB index is the real guard)
 *   EDGE-3 unknown / non-mother id → inline "Unknown mother", no navigation, no visit
 * behavior-over-snapshot; stubs the merged backend POST /v1/billing/visits via page.route.
 *
 * Money: totalGel on the wire is TETRI; a fresh tab is 0 → the tab shows "₾0.00" (§M+1/EDGE-4).
 */

const VISITS = (u: URL) => u.pathname === "/v1/billing/visits";
const MOTHER_ID = "11111111-1111-1111-1111-111111111111";

// The canonical Visit Tab now loads its line items on landing (us_post_charges shared-surface
// delta). Stub the empty tab so the open-flow assertions still reach the "No charges yet" state.
const LINE_ITEMS = (u: URL) => /\/v1\/billing\/visits\/[^/]+\/line-items$/.test(u.pathname);
async function stubEmptyLineItems(
  page: import("@playwright/test").Page,
): Promise<void> {
  await page.route(LINE_ITEMS, async (route: Route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: [] });
    return route.fallback();
  });
}

const NEW_VISIT = {
  id: "v-new",
  motherId: MOTHER_ID,
  status: "open",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 0, // ₾0.00 at open
};

test.describe("/console/today — open visit", () => {
  test("ac1_open_new_visit_lands_on_empty_tab_total_zero", async ({ page }) => {
    await page.route(VISITS, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 201, json: { visit: NEW_VISIT, created: true } });
      }
      return route.fallback();
    });
    await stubEmptyLineItems(page);

    await page.goto("/console/today");
    await expect(page.getByRole("heading", { name: "Today / Arrivals", level: 1 })).toBeVisible();

    await page.getByLabel("Mother ID").fill(MOTHER_ID);
    await page.getByRole("button", { name: "Open visit" }).click();

    // Landed on the canonical Visit Tab for the new visit id.
    await expect(page).toHaveURL(/\/console\/visits\/v-new$/);
    await expect(page.getByRole("heading", { name: "Visit tab", level: 1 })).toBeVisible();
    // Status pill conveys "Open" with text; total is VAT-inclusive ₾0.00 at open (EDGE-4).
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByText("₾0.00")).toBeVisible();
    // Empty tab is the normal open state, not an error.
    await expect(page.getByText(/No charges yet/)).toBeVisible();
    // A new open shows NO already-open banner.
    await expect(page.getByText(/already has an open visit/)).toHaveCount(0);
  });

  test("ac2_reuse_shows_already_open_banner_on_same_tab", async ({ page }) => {
    // 200 + created:false ⇒ reuse. The live tab may already carry a total (read-back), never an error.
    const live = { ...NEW_VISIT, id: "v-live", totalGel: 3400 };
    await page.route(VISITS, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 200, json: { visit: live, created: false } });
      }
      return route.fallback();
    });
    await stubEmptyLineItems(page);

    await page.goto("/console/today");
    await page.getByLabel("Mother ID").fill(MOTHER_ID);
    await page.getByRole("button", { name: "Open visit" }).click();

    await expect(page).toHaveURL(/\/console\/visits\/v-live$/);
    // Neutral already-open notice (AC-2/D-3), dismissible.
    const banner = page.getByText("This mother already has an open visit — showing her existing tab.");
    await expect(banner).toBeVisible();
    // The reuse tab shows the live total (₾34.00), not ₾0.00.
    await expect(page.getByText("₾34.00")).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(banner).toHaveCount(0);
  });

  test("edge1_double_click_opens_only_once", async ({ page }) => {
    let posts = 0;
    await page.route(VISITS, async (route: Route) => {
      if (route.request().method() === "POST") {
        posts += 1;
        // Delay so the second click lands while the first is in flight (button disabled).
        await new Promise((r) => setTimeout(r, 150));
        return route.fulfill({ status: 201, json: { visit: NEW_VISIT, created: true } });
      }
      return route.fallback();
    });
    await stubEmptyLineItems(page);

    await page.goto("/console/today");
    await page.getByLabel("Mother ID").fill(MOTHER_ID);
    // The submit button is the sole button in the form; select it structurally so the locator is
    // stable across its label flip ("Open visit" → "Opening…").
    const button = page.locator("form button[type=submit]");
    await button.click();
    // In flight, the button disables + relabels — a second click is a no-op (single-submit guard).
    await expect(button).toBeDisabled();
    await expect(button).toHaveText("Opening…");
    await button.click({ force: true }).catch(() => {});

    await expect(page).toHaveURL(/\/console\/visits\/v-new$/);
    expect(posts).toBe(1);
  });

  test("edge3_unknown_mother_shows_inline_error_no_navigation", async ({ page }) => {
    await page.route(VISITS, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 404, json: { status: "unknown_mother" } });
      }
      return route.fallback();
    });

    await page.goto("/console/today");
    await page.getByLabel("Mother ID").fill(MOTHER_ID);
    await page.getByRole("button", { name: "Open visit" }).click();

    await expect(
      page.getByText("Unknown mother — this person is not a registered mother."),
    ).toBeVisible();
    // No visit created ⇒ still on Today / Arrivals.
    await expect(page).toHaveURL(/\/console\/today$/);
  });

  test("client_guard_rejects_malformed_mother_id_no_request", async ({ page }) => {
    let posted = false;
    await page.route(VISITS, async (route: Route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 201, json: { visit: NEW_VISIT, created: true } });
    });
    await page.goto("/console/today");
    await page.getByLabel("Mother ID").fill("not-a-uuid");
    await page.getByRole("button", { name: "Open visit" }).click();
    await expect(page.getByText("Enter a valid mother ID.")).toBeVisible();
    expect(posted).toBe(false); // blocked at the client guard, no network call
  });

  test("verify_cold_deeplink_to_visit_tab_shows_prompt_not_error", async ({ page }) => {
    // A direct navigation to the Visit Tab with no session handoff (this story exposes POST open/reuse
    // but no GET-visit-by-id — the build's documented deviation). The tab must degrade to a neutral
    // prompt back to Today / Arrivals, NEVER an error or a crash (visit-tab.tsx cold phase).
    await page.goto("/console/visits/v-cold");
    // Scope to the VisitTab's own region ("Visit tab") — a bare page.getByRole("alert") would also
    // match Next.js dev-mode's always-present (empty) route-announcer portal, not the component.
    const region = page.getByRole("region", { name: "Visit tab" });
    // No handoff in sessionStorage ⇒ cold-landing prompt + a link back to Today. Not an error state.
    await expect(region.getByRole("link", { name: "Today / Arrivals" })).toBeVisible();
    await expect(region.getByRole("alert")).toHaveCount(0); // the tab paints no error on a cold land
    // No populated header / total is painted without a real handoff.
    await expect(region.getByText(/Total \(VAT incl\.\)/)).toHaveCount(0);
    await expect(region.getByText(/No charges yet/)).toHaveCount(0);
  });

  test("ac4_non_operator_403_redirects_and_never_paints_a_tab", async ({ page }) => {
    await page.route(VISITS, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      }
      return route.fallback();
    });
    await page.goto("/console/today");
    await page.getByLabel("Mother ID").fill(MOTHER_ID);
    await page.getByRole("button", { name: "Open visit" }).click();
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByRole("heading", { name: "Visit tab" })).toHaveCount(0);
  });
});
