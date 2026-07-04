import { expect, test, type Route } from "@playwright/test";

/**
 * Mother self-settles her OWN closed visit at the desk — us_close_visit (D-6; /app/tab):
 *   AC-2   a mother whose visit is `closed` sees a Mark paid action → Settled outcome
 *   AC-5   a still-open visit offers NO mark-paid (the §10 lifecycle: settle needs closed, EDGE-7)
 *   EDGE-7 mark-paid on a not-yet-closed visit → "not closed yet" notice (defensive)
 * Close itself stays operator-only — the mother's tab never offers Close. behavior-over-snapshot;
 * stubs GET /v1/billing/visits/me + POST .../mark-paid via page.route. Money on the wire is TETRI
 * (₾). The ownership re-check is server-side; the mother only ever reaches her own visit via /me.
 */

const VISIT_ID = "v-mine";
const ME = (u: URL) => u.pathname === "/v1/billing/visits/me";
const MARK_PAID = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/mark-paid`;

const base = {
  id: VISIT_ID,
  motherId: "11111111-1111-1111-1111-111111111111",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: "2026-07-02T12:00:00Z",
  closedBy: "op1",
  totalGel: 3200, // ₾32.00
  paymentMethod: null,
  settledAt: null,
  settledBy: null,
};

const CLOSED_VISIT = { ...base, status: "closed" };
const OPEN_VISIT = { ...base, status: "open", closedAt: null, closedBy: null, totalGel: 3200 };
const SETTLED_VISIT = {
  ...base,
  status: "settled",
  paymentMethod: "desk",
  settledAt: "2026-07-02T12:05:00Z",
  settledBy: base.motherId, // the mother marked it herself (D-6)
};

test.describe("/app/tab — mother self-settle", () => {
  test("ac2_mother_marks_own_closed_visit_paid_shows_settled", async ({ page }) => {
    await page.route(ME, async (route: Route) => route.fulfill({ status: 200, json: CLOSED_VISIT }));
    await page.route(MARK_PAID, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 200, json: { visit: SETTLED_VISIT, totalGel: 3200, settled: true } });
      return route.fallback();
    });

    await page.goto("/app/tab");
    await expect(page.getByText("Closed", { exact: true })).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾32.00")).toBeVisible();

    await page.getByRole("button", { name: "Mark paid" }).click();
    await expect(page.getByText("Visit settled. ₾32.00")).toBeVisible();
    await expect(page.getByText("Settled", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark paid" })).toHaveCount(0);
  });

  test("open_visit_offers_no_mark_paid_action", async ({ page }) => {
    // §10 lifecycle: a visit must be closed before it can be settled (EDGE-7). No affordance on open.
    await page.route(ME, async (route: Route) => route.fulfill({ status: 200, json: OPEN_VISIT }));
    await page.goto("/app/tab");
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark paid" })).toHaveCount(0);
    // The mother never gets a Close action either — close is operator-only.
    await expect(page.getByRole("button", { name: "Close visit" })).toHaveCount(0);
  });

  test("edge7_mark_paid_visit_not_closed_shows_notice", async ({ page }) => {
    // Defensive: if the server reports the visit is not closed (race), surface the notice.
    await page.route(ME, async (route: Route) => route.fulfill({ status: 200, json: CLOSED_VISIT }));
    await page.route(MARK_PAID, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 409, json: { error: "visit_not_closed", currentStatus: "open" } });
      return route.fallback();
    });

    await page.goto("/app/tab");
    await page.getByRole("button", { name: "Mark paid" }).click();
    await expect(page.getByText("This visit is not closed yet — close it first.")).toBeVisible();
    // No settled outcome painted.
    await expect(page.getByText(/Visit settled/)).toHaveCount(0);
  });
});
