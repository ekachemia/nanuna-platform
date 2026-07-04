import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Void a line item pre-settlement (reception_admin/admin) — us_void_line_item:
 *   AC-1   void a live row on an OPEN visit with a reason → row shows Voided + reason, total ↓
 *   AC-2   the Void confirm is disabled until a non-empty (trimmed) reason exists
 *   EDGE-3 a whitespace-only reason keeps the confirm disabled (no void, no change)
 *   AC-3   a SETTLED visit offers no Void action; a refund hint links to the refund path
 *   EDGE-1 a void that races a just-settled visit → "settled — use refund" notice, row unchanged
 *   AC-5   an already-voided row has no Void action (idempotent; row stays voided)
 *   AC-5   a non-operator (403) is redirected to /403 and no tab is painted
 * behavior-over-snapshot; stubs the MERGED backend billing endpoints via page.route.
 *
 * The tab is reached through the real open flow (Today → Open visit) which writes the visit
 * handoff (us_open_visit). Money on the wire is TETRI; the operator sees ₾ (850 → ₾8.50). Only
 * the reason travels in the void body — the actor (voided_by) is server-derived (§3).
 */

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";
const VISIT_ID = "v-tab";

// The handoff total mirrors the current live (non-voided) charges on the tab — the tab's running
// total is the handoff total adjusted by the void/post deltas (matching us_post_charges / us_close).
const openVisit = (over: Record<string, unknown> = {}) => ({
  id: VISIT_ID,
  motherId: MOTHER_ID,
  status: "open",
  openedAt: "2026-07-02T10:00:00Z",
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 1350, // ₾13.50 = Latte (₾8.50) + Muffin (₾5.00), the two seeded live rows
  paymentMethod: null,
  settledAt: null,
  settledBy: null,
  ...over,
});

const line = (over: Record<string, unknown> = {}) => ({
  id: "li-latte",
  visitId: VISIT_ID,
  type: "cafe",
  sourceRef: "c1",
  description: "Latte",
  quantity: 1,
  amountGel: 850, // ₾8.50
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  createdAt: "2026-07-02T10:05:00Z",
  ...over,
});

const muffin = (over: Record<string, unknown> = {}) =>
  line({ id: "li-muffin", sourceRef: "c2", description: "Muffin", amountGel: 500, ...over });

const isVisits = (u: URL) => u.pathname === "/v1/billing/visits";
const isLineItems = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/line-items`;
const isVoid = (u: URL) => u.pathname === "/v1/billing/line-items/li-latte/void";

/** Stub the open flow so navigating from Today lands on the open Visit Tab. */
async function stubOpen(page: Page, visit = openVisit()): Promise<void> {
  await page.route(isVisits, async (route: Route) => {
    if (route.request().method() === "POST")
      return route.fulfill({ status: 201, json: { visit, created: true } });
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

test.describe("/console/visits/:id — void line item", () => {
  test("ac1_void_row_marks_voided_with_reason_and_decrements_total", async ({ page }) => {
    let voidBody: Record<string, unknown> | null = null;
    let voided = false;
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: [voided ? line({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "Wrong item" }) : line(), muffin()],
        });
      return route.fallback();
    });
    await page.route(isVoid, async (route: Route) => {
      if (route.request().method() === "POST") {
        voidBody = route.request().postDataJSON();
        voided = true;
        return route.fulfill({
          status: 200,
          json: {
            lineItem: line({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "Wrong item" }),
            voided: true,
          },
        });
      }
      return route.fallback();
    });

    await landOnTab(page);
    // Two live rows; running total = ₾8.50 + ₾5.00 = ₾13.50.
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾13.50")).toBeVisible();

    // Void the Latte row.
    const latteRow = page.getByRole("row", { name: /Latte/ });
    await latteRow.getByRole("button", { name: "Void" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Void this charge?" })).toBeVisible();
    // The item being voided is echoed for confirmation.
    await expect(dialog.getByText("Latte")).toBeVisible();
    // Confirm is disabled until a reason is entered.
    await expect(dialog.getByRole("button", { name: "Void charge" })).toBeDisabled();
    await dialog.getByLabel("Reason (required)").fill("Wrong item");
    await dialog.getByRole("button", { name: "Void charge" }).click();

    // The row now renders as voided with its reason; the total drops to ₾5.00.
    const voidedRow = page.getByRole("row", { name: /Latte/ });
    await expect(voidedRow.getByText("Voided", { exact: true })).toBeVisible();
    await expect(voidedRow.getByText(/Wrong item/)).toBeVisible();
    // A voided row is no longer actionable (AC-5).
    await expect(voidedRow.getByRole("button", { name: "Void" })).toHaveCount(0);
    await expect(page.getByText("Total (VAT incl.): ₾5.00")).toBeVisible();
    // Only the reason travels — the actor (voided_by) is server-derived (§3).
    expect(voidBody).toEqual({ reason: "Wrong item" });
  });

  test("ac2_confirm_disabled_until_reason_and_whitespace_only_rejected", async ({ page }) => {
    // AC-2 + EDGE-3: an empty or whitespace-only reason keeps the confirm disabled — no void.
    await stubOpen(page, openVisit({ totalGel: 850 })); // one live Latte row
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("row", { name: /Latte/ }).getByRole("button", { name: "Void" }).click();
    const dialog = page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "Void charge" });
    await expect(confirm).toBeDisabled();
    // Whitespace-only reason: still disabled (trimmed to empty).
    await dialog.getByLabel("Reason (required)").fill("   ");
    await expect(confirm).toBeDisabled();
    // A real reason enables it.
    await dialog.getByLabel("Reason (required)").fill("mistake");
    await expect(confirm).toBeEnabled();
  });

  test("ac3_settled_visit_offers_no_void_and_links_to_refund", async ({ page }) => {
    // On a settled visit the tab offers no Void action; a refund hint links to the refund path.
    const settled = openVisit({ status: "settled", paymentMethod: "desk", settledAt: "2026-07-02T12:00:00Z", settledBy: "op1", totalGel: 850 });
    await stubOpen(page, settled);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });

    await landOnTab(page);
    await expect(page.getByRole("cell", { name: "Latte", exact: true })).toBeVisible();
    // No Void action anywhere on a settled tab (AC-3).
    await expect(page.getByRole("button", { name: "Void" })).toHaveCount(0);
    // The refund hint points to the refund path (UX-D3).
    await expect(page.getByText("This visit is settled — corrections are now refunds.")).toBeVisible();
  });

  test("edge1_void_race_settled_shows_use_refund_notice_row_unchanged", async ({ page }) => {
    // The visit still reads open on the tab, but settles under the operator: the void is rejected
    // 409 visit_settled; the row is unchanged and the dialog surfaces the refund message (EDGE-1).
    await stubOpen(page, openVisit({ totalGel: 850 })); // one live Latte row
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });
    await page.route(isVoid, async (route: Route) => {
      if (route.request().method() === "POST")
        return route.fulfill({ status: 409, json: { status: "visit_settled" } });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("row", { name: /Latte/ }).getByRole("button", { name: "Void" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason (required)").fill("too late");
    await dialog.getByRole("button", { name: "Void charge" }).click();

    await expect(
      dialog.getByRole("alert").getByText("This visit is settled — corrections are now refunds."),
    ).toBeVisible();
    // The row is unchanged: still live (its Void action remains once the dialog closes) and the
    // running total is intact — the void never landed.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("row", { name: /Latte/ }).getByRole("button", { name: "Void" })).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾8.50")).toBeVisible();
  });

  test("ac5_already_voided_row_has_no_void_action", async ({ page }) => {
    // A voided row stays visible (not deleted, D-2) and is never re-actionable (AC-5).
    // The handoff total already excludes the voided Latte — only the live Muffin (₾5.00) counts.
    await stubOpen(page, openVisit({ totalGel: 500 }));
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: [
            line({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "duplicate" }),
            muffin(),
          ],
        });
      return route.fallback();
    });

    await landOnTab(page);
    // The voided Latte row shows the Voided badge + reason and NO Void action.
    const latteRow = page.getByRole("row", { name: /Latte/ });
    await expect(latteRow.getByText("Voided", { exact: true })).toBeVisible();
    await expect(latteRow.getByText(/duplicate/)).toBeVisible();
    await expect(latteRow.getByRole("button", { name: "Void" })).toHaveCount(0);
    // The live Muffin row still has its Void action.
    await expect(page.getByRole("row", { name: /Muffin/ }).getByRole("button", { name: "Void" })).toBeVisible();
    // Voided item excluded from the running total: only ₾5.00 (Muffin).
    await expect(page.getByText("Total (VAT incl.): ₾5.00")).toBeVisible();
  });

  test("ac5_non_operator_403_on_line_items_redirects_and_never_paints", async ({ page }) => {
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

  // --- verify[fe] gap fills -------------------------------------------------

  test("edge2_void_a_service_type_line_item_works_the_same_from_the_tab", async ({ page }) => {
    // EDGE-2: a void may target ANY line-item type — service (booking.done) / childcare
    // (custody.released), not just café/retail. The FE treats every type uniformly: the void
    // action + reason dialog + voided display work regardless of type. (The FE never un-renders
    // the booking / reopens custody — it only marks the billing charge voided; no cross-service
    // write is even reachable from this surface.)
    const svcVisit = (u: URL) => u.pathname === `/v1/billing/visits/${VISIT_ID}/line-items`;
    const svcVoid = (u: URL) => u.pathname === "/v1/billing/line-items/li-svc/void";
    const svc = (over: Record<string, unknown> = {}) =>
      line({ id: "li-svc", type: "service", sourceRef: "booking-9", description: "Haircut", amountGel: 2000, ...over });

    let voided = false;
    await stubOpen(page, openVisit({ totalGel: 2000 }));
    await page.route(svcVisit, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: [voided ? svc({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "no-show" }) : svc()],
        });
      return route.fallback();
    });
    await page.route(svcVoid, async (route: Route) => {
      if (route.request().method() === "POST") {
        voided = true;
        return route.fulfill({
          status: 200,
          json: { lineItem: svc({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "no-show" }), voided: true },
        });
      }
      return route.fallback();
    });

    await landOnTab(page);
    // The service row carries the service type badge AND the per-row Void action (any type voidable).
    const svcRow = page.getByRole("row", { name: /Haircut/ });
    await expect(svcRow.getByRole("button", { name: "Void" })).toBeVisible();
    await svcRow.getByRole("button", { name: "Void" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason (required)").fill("no-show");
    await dialog.getByRole("button", { name: "Void charge" }).click();

    // The service charge is now voided on the tab and excluded from the total.
    const voidedRow = page.getByRole("row", { name: /Haircut/ });
    await expect(voidedRow.getByText("Voided", { exact: true })).toBeVisible();
    await expect(voidedRow.getByText(/no-show/)).toBeVisible();
    await expect(page.getByText("Total (VAT incl.): ₾0.00")).toBeVisible();
  });

  test("ac1_a11y_announces_the_void_and_recomputed_total_via_aria_live", async ({ page }) => {
    // a11y: a successful void updates a polite aria-live region announcing the recomputed total,
    // so a screen-reader operator hears the money change (WCAG AA). Latte ₾8.50 + Muffin ₾5.00 =
    // ₾13.50 → void the Latte → announced total ₾5.00.
    let voided = false;
    await stubOpen(page);
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: [voided ? line({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "Wrong item" }) : line(), muffin()],
        });
      return route.fallback();
    });
    await page.route(isVoid, async (route: Route) => {
      if (route.request().method() === "POST") {
        voided = true;
        return route.fulfill({
          status: 200,
          json: { lineItem: line({ voidedAt: "2026-07-02T11:00:00Z", voidedBy: "op1", voidReason: "Wrong item" }), voided: true },
        });
      }
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("row", { name: /Latte/ }).getByRole("button", { name: "Void" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason (required)").fill("Wrong item");
    await dialog.getByRole("button", { name: "Void charge" }).click();

    // The polite live region carries the recomputed total (the operator hears the money change).
    const live = page.locator('[aria-live="polite"][role="status"]');
    await expect(live).toContainText("₾5.00");
  });

  test("a11y_dialog_opens_focused_on_reason_and_disabled_confirm_is_described", async ({ page }) => {
    // a11y spot-check on the interactive void confirm: role=dialog + aria-modal, focus opens on the
    // reason field (focus-trap entry), and while the confirm is disabled it is associated with the
    // required-reason hint via aria-describedby so its accessible name explains why (WCAG AA).
    await stubOpen(page, openVisit({ totalGel: 850 }));
    await page.route(isLineItems, async (route: Route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: [line()] });
      return route.fallback();
    });

    await landOnTab(page);
    await page.getByRole("row", { name: /Latte/ }).getByRole("button", { name: "Void" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    // Focus lands on the reason field on open (focus-trap entry).
    await expect(dialog.getByLabel("Reason (required)")).toBeFocused();
    // The disabled confirm is described by the required-reason hint (accessible name explains why).
    const confirm = dialog.getByRole("button", { name: "Void charge" });
    await expect(confirm).toBeDisabled();
    const describedBy = await confirm.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    // useId() ids (e.g. ":r2:") aren't valid raw CSS id selectors — match by the id attribute.
    await expect(dialog.locator(`[id="${describedBy}"]`)).toHaveText("A reason is required to void a charge.");
    // Esc cancels the dialog (keyboard-operable).
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

});
