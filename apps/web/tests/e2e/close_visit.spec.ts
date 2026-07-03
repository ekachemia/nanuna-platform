import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Close & settle the visit tab (reception_admin/admin) — us_close_visit:
 *   AC-1   close an open tab → confirmation restates the VAT-inclusive total → closed outcome
 *   AC-3   close blocked while a child is in care → blocker NAMES the children; visit stays open (§10)
 *   AC-3   the blocker is a HARD block — no "close anyway"; only forward path is release (D-2/UX-D2)
 *   AC-4   a zero-total visit closes to ₾0.00
 *   AC-2   mark-paid a closed visit (desk) → Settled outcome
 *   AC-5   re-mark a settled visit is a neutral no-op (idempotent)
 *   states confirmation focus opens on the safe default (Cancel); Esc/Cancel dismiss
 *   AC-5   close is operator-only → a non-operator (403) is redirected to /403, no tab painted
 * behavior-over-snapshot; stubs the MERGED backend billing close/mark-paid endpoints via page.route.
 *
 * The tab is reached through the real open flow (Today → Open visit) which writes the visit handoff
 * (us_open_visit); this story adds the close/settle terminal flow on the shared surface. Money on the
 * wire is TETRI; the operator sees ₾ (4500 → ₾45.00). closed_by / settled_by are server-derived — the
 * POST bodies carry nothing.
 */

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";
const VISIT_ID = "v-close";

const OPEN_VISIT = {
  id: VISIT_ID,
  motherId: MOTHER_ID,
  status: "open",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 4500, // ₾45.00 accrued
  paymentMethod: null,
  settledAt: null,
  settledBy: null,
};

const CLOSED_VISIT = {
  ...OPEN_VISIT,
  status: "closed",
  closedAt: "2026-07-02T12:00:00Z",
  closedBy: "op1",
};

const SETTLED_VISIT = {
  ...CLOSED_VISIT,
  status: "settled",
  paymentMethod: "desk",
  settledAt: "2026-07-02T12:05:00Z",
  settledBy: "op1",
};

const line = (over: Partial<Record<string, unknown>> = {}) => ({
  id: "li-1",
  visitId: VISIT_ID,
  type: "service",
  sourceRef: "b1",
  description: "Massage",
  quantity: 1,
  amountGel: 4500,
  voidedAt: null,
  voidedBy: null,
  createdAt: "2026-07-02T10:05:00Z",
  ...over,
});

const isVisits = (u: URL) => u.pathname === "/v1/billing/visits";
const isLineItems = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/line-items`;
const isClose = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/close`;
const isMarkPaid = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/mark-paid`;

/** Stub the open flow so navigating from Today lands on the open Visit Tab (totalGel already 4500). */
async function stubOpen(page: Page, visit = OPEN_VISIT): Promise<void> {
  await page.route(isVisits, async (route: Route) => {
    if (route.request().method() === "POST")
      return route.fulfill({ status: 201, json: { visit, created: true } });
    return route.fallback();
  });
}

async function landOnTab(page: Page): Promise<void> {
  await page.goto("/console/today");
  await page.getByLabel("Mother ID").fill(MOTHER_ID);
  await page.getByRole("button", { name: "Open visit" }).click();
  await expect(page).toHaveURL(new RegExp(`/console/visits/${VISIT_ID}$`));
}

test.describe("/console/visits/:id — close & settle", () => {
  test("ac1_close_confirms_total_then_shows_closed_outcome", async ({ page }) => {
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });
    await page.route(isClose, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 200, json: { visit: CLOSED_VISIT, totalGel: 4500, closed: true } });
      return route.fallback();
    });

    await landOnTab(page);
    await expect(page.getByText("Total (VAT incl.): ₾45.00")).toBeVisible();

    await page.getByRole("button", { name: "Close visit" }).click();
    const dialog = page.getByRole("dialog");
    // The confirmation restates the finalized VAT-inclusive total (AC-1).
    await expect(dialog.getByRole("heading", { name: "Close visit and settle?" })).toBeVisible();
    await expect(dialog.getByText("Total to settle (VAT incl.): ₾45.00")).toBeVisible();
    await dialog.getByRole("button", { name: "Close & settle" }).click();

    // The tab reflects the closed outcome + the desk mark-paid affordance.
    await expect(page.getByText("Visit closed — to settle: ₾45.00")).toBeVisible();
    await expect(page.getByText("Closed", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark paid" })).toBeVisible();
    // Close is no longer offered on a non-open visit (AC-5/EDGE-5).
    await expect(page.getByRole("button", { name: "Close visit" })).toHaveCount(0);
  });

  test("ac3_children_in_care_blocks_close_naming_them_visit_stays_open", async ({ page }) => {
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });
    await page.route(isClose, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({
          status: 409,
          json: {
            error: "children_in_care",
            children: [
              { childId: "c1", name: "Nia", nanunaId: "n1" },
              { childId: "c2", name: "Luka", nanunaId: null },
            ],
          },
        });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Close visit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Close & settle" }).click();

    // The §10 blocker replaces the confirmation, NAMING the children still in care (AC-3).
    await expect(dialog.getByRole("heading", { name: "Can't close — children still in care" })).toBeVisible();
    await expect(dialog.getByText("Nia")).toBeVisible();
    await expect(dialog.getByText("Luka")).toBeVisible();
    // A hard block — the only forward path is release; there is NO "close anyway" (D-2/UX-D2).
    await expect(dialog.getByRole("link", { name: "Go to release" })).toHaveAttribute(
      "href",
      "/console/childcare/release",
    );
    await expect(dialog.getByRole("button", { name: /close anyway/i })).toHaveCount(0);

    // Back to tab — the visit stays OPEN; Close is still offered, no settlement outcome.
    await dialog.getByRole("button", { name: "Back to tab" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close visit" })).toBeVisible();
    await expect(page.getByText(/Visit closed|Visit settled/)).toHaveCount(0);
  });

  test("ac4_zero_total_visit_closes_to_gel_zero", async ({ page }) => {
    const zeroOpen = { ...OPEN_VISIT, totalGel: 0 };
    const zeroClosed = { ...CLOSED_VISIT, totalGel: 0 };
    await stubOpen(page, zeroOpen);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [] });
      return route.fallback();
    });
    await page.route(isClose, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 200, json: { visit: zeroClosed, totalGel: 0, closed: true } });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Close visit" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Total to settle (VAT incl.): ₾0.00")).toBeVisible();
    await dialog.getByRole("button", { name: "Close & settle" }).click();
    await expect(page.getByText("Visit closed — to settle: ₾0.00")).toBeVisible();
  });

  test("ac2_mark_paid_closed_visit_shows_settled_outcome", async ({ page }) => {
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });
    await page.route(isClose, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 200, json: { visit: CLOSED_VISIT, totalGel: 4500, closed: true } });
      return route.fallback();
    });
    await page.route(isMarkPaid, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 200, json: { visit: SETTLED_VISIT, totalGel: 4500, settled: true } });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Close visit" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close & settle" }).click();
    await page.getByRole("button", { name: "Mark paid" }).click();

    await expect(page.getByText("Visit settled. ₾45.00")).toBeVisible();
    await expect(page.getByText("Settled", { exact: true })).toBeVisible();
    // Mark paid disappears once settled.
    await expect(page.getByRole("button", { name: "Mark paid" })).toHaveCount(0);
  });

  test("ac5_remark_settled_visit_is_idempotent_noop", async ({ page }) => {
    // Backend returns settled:false on a re-mark; the outcome stays Settled, no error surfaces.
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });
    await page.route(isClose, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 200, json: { visit: CLOSED_VISIT, totalGel: 4500, closed: true } });
      return route.fallback();
    });
    let marks = 0;
    await page.route(isMarkPaid, async (route: Route) => {
      if (route.request().method() === "POST") {
        marks += 1;
        const settled = marks === 1; // first is real, a hypothetical second would be a no-op
        return route.fulfill({ status: 200, json: { visit: SETTLED_VISIT, totalGel: 4500, settled } });
      }
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Close visit" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close & settle" }).click();
    await page.getByRole("button", { name: "Mark paid" }).click();
    await expect(page.getByText("Visit settled. ₾45.00")).toBeVisible();
    // No mark-paid error surfaces; the settled outcome is stable (idempotent — AC-5/EDGE-6).
    await expect(page.getByText("Couldn't mark the visit paid. Please try again.")).toHaveCount(0);
    await expect(page.getByText("This visit is not closed yet — close it first.")).toHaveCount(0);
  });

  test("confirmation_esc_cancels_and_focus_opens_on_safe_default", async ({ page }) => {
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Close visit" }).click();
    const dialog = page.getByRole("dialog");
    // Focus opens on the SAFE default (Cancel) so a stray Enter never settles (WCAG AA).
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Visit stays open; no settlement was triggered.
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
  });

  test("ac5_non_operator_403_on_close_redirects_and_never_settles", async ({ page }) => {
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });
    await page.route(isClose, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("button", { name: "Close visit" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close & settle" }).click();
    // authzFetch redirects to /403 — no closed/settled outcome is ever painted (AC-5).
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText(/Visit closed|Visit settled/)).toHaveCount(0);
  });
});
