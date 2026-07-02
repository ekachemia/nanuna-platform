import { expect, test, type Route } from "@playwright/test";

/**
 * Check in & assign a Nanuna (reception_admin/nanuna) — us_child_checkin_assign:
 *   AC-1/AC-2 check a child in → land on the in-care confirmation with the assigned caregiver + time
 *   AC-3/EDGE-4 all caregivers at the 1:2 cap → whole-screen "No caregiver available" block, nothing checked in
 *   AC-4/EDGE-2 a child already in care → inline "already in care" outcome, no duplicate
 *   AC-5 multi-child: some assigned, some blocked → per-child result rows, batch not failed
 *   EDGE-3 mother has no open visit → full-screen "Open a visit first", no check-in control
 *   EDGE-1 double-click submits the check-in only ONCE (the DB is the real cap/custody guard)
 * behavior-over-snapshot; stubs the merged backend POST /v1/childcare/checkin via page.route.
 *
 * Only childIds travel on the wire — mother_id / visit_id / nanuna_id are server-resolved (§3);
 * the assigned caregiver comes back on the result, the FE never picks one (D-1).
 */

const CHECKIN = (u: URL) => u.pathname === "/v1/childcare/checkin";
const CHILD_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const CHILD_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const NANUNA = "cccccccc-cccc-cccc-cccc-cccccccccccc";

/** Fill the first child-id input then add + fill a second when a second id is given. */
async function enterChildren(page: import("@playwright/test").Page, ids: string[]) {
  const first = page.getByLabel("Child ID").first();
  await first.fill(ids[0]!);
  for (let i = 1; i < ids.length; i++) {
    await page.getByRole("button", { name: "Add child" }).click();
    await page.getByLabel("Child ID").nth(i).fill(ids[i]!);
  }
}

test.describe("/console/childcare/checkin — check in & assign", () => {
  test("ac1_ac2_single_child_lands_on_in_care_confirmation_with_caregiver", async ({ page }) => {
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        // §3 — only childIds on the wire.
        expect(JSON.parse(route.request().postData() ?? "{}")).toEqual({ childIds: [CHILD_A] });
        return route.fulfill({
          status: 200,
          json: {
            visitId: "v1",
            results: [
              { childId: CHILD_A, status: "checked_in", custodyId: "cust-1", nanunaId: NANUNA, checkInAt: "2026-07-02T10:00:00Z" },
            ],
          },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await expect(page.getByRole("heading", { name: "Check in children", level: 1 })).toBeVisible();

    await enterChildren(page, [CHILD_A]);
    await page.getByRole("button", { name: "Check in", exact: true }).click();

    // Terminal success — the assigned caregiver + time are shown (AC-1/AC-2).
    await expect(page.getByRole("heading", { name: "Checked in" })).toBeVisible();
    await expect(page.getByText(NANUNA)).toBeVisible();
    // The whole-screen cap block never appears on success.
    await expect(page.getByRole("heading", { name: "No caregiver available" })).toHaveCount(0);
  });

  test("ac3_edge4_all_at_cap_shows_whole_screen_block_nothing_checked_in", async ({ page }) => {
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({
          status: 200,
          json: { visitId: "v1", results: [{ childId: CHILD_A, status: "ratio_cap_reached" }] },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await enterChildren(page, [CHILD_A]);
    await page.getByRole("button", { name: "Check in", exact: true }).click();

    // AC-3 whole-screen block; the reassurance makes clear nothing was checked in / charged.
    await expect(page.getByRole("heading", { name: "No caregiver available" })).toBeVisible();
    await expect(page.getByText("No child was checked in.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("ac5_mixed_batch_shows_per_child_assigned_and_blocked_rows", async ({ page }) => {
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({
          status: 200,
          json: {
            visitId: "v1",
            results: [
              { childId: CHILD_A, status: "checked_in", custodyId: "c1", nanunaId: NANUNA, checkInAt: "2026-07-02T10:00:00Z" },
              { childId: CHILD_B, status: "ratio_cap_reached" },
            ],
          },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await enterChildren(page, [CHILD_A, CHILD_B]);
    await page.getByRole("button", { name: "Check in", exact: true }).click();

    // Mixed-result header appears; both an assigned row and a blocked row are shown (AC-5).
    await expect(page.getByText("Some children couldn't be checked in")).toBeVisible();
    await expect(page.getByText(NANUNA)).toBeVisible();
    await expect(page.getByText(/every caregiver is at the maximum of 2 children/)).toBeVisible();
  });

  test("ac4_edge2_already_in_care_shows_inline_blocked_outcome", async ({ page }) => {
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({
          status: 200,
          json: { visitId: "v1", results: [{ childId: CHILD_A, status: "already_in_care" }] },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await enterChildren(page, [CHILD_A]);
    await page.getByRole("button", { name: "Check in", exact: true }).click();

    await expect(page.getByText("This child is already in care.")).toBeVisible();
  });

  test("edge3_no_open_visit_shows_full_screen_notice_no_control", async ({ page }) => {
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 409, json: { status: "no_open_visit" } });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await enterChildren(page, [CHILD_A]);
    await page.getByRole("button", { name: "Check in", exact: true }).click();

    // EDGE-3 — the screen cannot proceed; a clear "open a visit first" notice with a way back.
    await expect(page.getByRole("heading", { name: "Open a visit first" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Today / Arrivals" })).toBeVisible();
  });

  test("edge1_double_click_checks_in_only_once", async ({ page }) => {
    let posts = 0;
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        posts += 1;
        await new Promise((r) => setTimeout(r, 150));
        return route.fulfill({
          status: 200,
          json: {
            visitId: "v1",
            results: [
              { childId: CHILD_A, status: "checked_in", custodyId: "c1", nanunaId: NANUNA, checkInAt: "2026-07-02T10:00:00Z" },
            ],
          },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await enterChildren(page, [CHILD_A]);
    // Select the submit button structurally so the locator is stable across its label
    // flip ("Check in" → "Checking in…") while the request is in flight.
    const button = page.locator("form button[type=submit]");
    await button.click();
    await expect(button).toBeDisabled(); // single-submit guard (defense-in-depth; DB is authoritative)
    await button.click({ force: true }).catch(() => {});

    await expect(page.getByRole("heading", { name: "Checked in" })).toBeVisible();
    expect(posts).toBe(1);
  });

  test("operator_only_guard_non_operator_403_redirects_and_never_paints_result", async ({ page }) => {
    // A non-operator (e.g. a mother) who reaches this console and submits gets a
    // uniform authz 403 from the endpoint. authzFetch redirects to /403 and the
    // console stops — it must NOT paint a check-in result or a transport-error
    // notice (threat-model UI gate; backend RolesGuard + RLS are authoritative).
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/checkin");
    await enterChildren(page, [CHILD_A]);
    await page.getByRole("button", { name: "Check in", exact: true }).click();

    await expect(page).toHaveURL(/\/403$/);
    // No result screen — neither a confirmation nor a transport-error notice paints.
    await expect(page.getByRole("heading", { name: "Checked in" })).toHaveCount(0);
    await expect(page.getByText("Something went wrong. Please try again.")).toHaveCount(0);
  });

  test("client_guard_blocks_empty_submit_no_request", async ({ page }) => {
    let posted = false;
    await page.route(CHECKIN, async (route: Route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 200, json: { visitId: "v1", results: [] } });
    });

    await page.goto("/console/childcare/checkin");
    // Leave the child-id field empty and submit.
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(page.getByText("Select at least one child.")).toBeVisible();
    expect(posted).toBe(false); // blocked at the client guard, no network call
  });
});
