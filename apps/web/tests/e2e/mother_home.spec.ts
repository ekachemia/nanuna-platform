import { expect, test, type Page } from "@playwright/test";

/**
 * Mother home dashboard (/app, Specs v2 · HOME · SLOTS) — behaviour over
 * snapshot, backend stubbed via page.route. Covers the section ORDER (which the
 * spec makes load-bearing), the live card insertion, both empty states, and the
 * mobile shell.
 *
 * The e2e suite runs the ENGLISH catalog (global-setup seeds nanuna_locale=en).
 */

const CHILDREN = (u: URL) => u.pathname === "/v1/profiles/children";
const BOOKINGS = (u: URL) => u.pathname === "/v1/scheduling/bookings";
const SERVICES = (u: URL) => u.pathname === "/v1/scheduling/services";
const VISIT_ME = (u: URL) => u.pathname === "/v1/billing/visits/me";

const NIA = {
  id: "c1",
  motherId: "m1",
  name: "Nia",
  dateOfBirth: "2021-03-10",
  allergies: "peanuts, dairy",
  medicalNotes: null,
  specialNeeds: null,
  preferences: null,
  photoUrl: null, // no photo -> incomplete chip
  archivedAt: null,
  createdAt: "x",
  updatedAt: "x",
};
const LUKA = { ...NIA, id: "c2", name: "Luka", allergies: null, photoUrl: "/hero.jpg" };

const SERVICE = { id: "s1", name: "Cut & blow-dry", category: "hair", active: true };

const BOOKING = {
  id: "b1",
  motherId: "m1",
  serviceId: "s1",
  providerId: "p1",
  roomId: "r1",
  visitId: null,
  type: "appointment",
  startAt: "2027-08-20T09:00:00.000Z",
  endAt: "2027-08-20T10:00:00.000Z",
  status: "booked",
  cancellationFeeGel: null,
  createdAt: "x",
  updatedAt: "x",
};

const OPEN_VISIT = {
  id: "v1",
  motherId: "m1",
  status: "open",
  openedAt: new Date(Date.now() - 95 * 60_000).toISOString(), // 1h 35m ago
  openedBy: "op1",
  closedAt: null,
  closedBy: null,
  totalGel: 8400, // ₾84.00
  paymentMethod: null,
  settledAt: null,
  settledBy: null,
};

async function stub(
  page: Page,
  opts: { children?: unknown[]; bookings?: unknown[]; visit?: unknown | null },
) {
  await page.route(CHILDREN, (r) => r.fulfill({ json: { children: opts.children ?? [] } }));
  await page.route(BOOKINGS, (r) => r.fulfill({ json: { bookings: opts.bookings ?? [] } }));
  await page.route(SERVICES, (r) => r.fulfill({ json: { services: [SERVICE] } }));
  await page.route(VISIT_ME, (r) =>
    opts.visit ? r.fulfill({ json: opts.visit }) : r.fulfill({ status: 404, json: {} }),
  );
}

test("shows children, the next booking, quick book and the bar", async ({ page }) => {
  await stub(page, { children: [NIA, LUKA], bookings: [BOOKING] });
  await page.goto("/app");

  await expect(page.getByRole("heading", { name: "My little ones" })).toBeVisible();
  await expect(page.getByText("Nia")).toBeVisible();
  await expect(page.getByText("Luka")).toBeVisible();

  // Derived meta: age and allergy count.
  await expect(page.getByText(/2 allergies/)).toBeVisible();
  await expect(page.getByText("No allergies")).toBeVisible();
  // A child with no photo is flagged, since caregivers use it to identify them.
  await expect(page.getByText("Photo missing")).toBeVisible();

  await expect(page.getByText("Cut & blow-dry")).toBeVisible();
  await expect(page.getByText("Quick book")).toBeVisible();
  await expect(page.getByText("Coffee with a view")).toBeVisible();

  // The add-child card is always last in the row.
  const cards = page.locator(".mapp-kids > *");
  await expect(cards.last()).toHaveClass(/mapp-child-add/);
});

test("with no visit open there is no live card", async ({ page }) => {
  await stub(page, { children: [NIA], bookings: [BOOKING], visit: null });
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "My little ones" })).toBeVisible();
  await expect(page.locator(".mapp-live")).toHaveCount(0);
});

test("an open visit inserts the live card ABOVE the children row", async ({ page }) => {
  await stub(page, { children: [NIA], bookings: [BOOKING], visit: OPEN_VISIT });
  await page.goto("/app");

  const live = page.locator(".mapp-live");
  await expect(live).toBeVisible();
  await expect(live).toContainText("Visit in progress");
  // Running total is real data from the visit head.
  await expect(live).toContainText("84");
  // Elapsed timer derived from openedAt.
  await expect(live.locator(".mapp-live-elapsed")).toContainText("1h");

  // Order is load-bearing: the card sits before the children heading.
  const liveY = (await live.boundingBox())?.y ?? 0;
  const kidsY =
    (await page.getByRole("heading", { name: "My little ones" }).boundingBox())?.y ?? 0;
  expect(liveY).toBeLessThan(kidsY);
});

test("no children: the add-child CTA is the hero and booking is visibly locked", async ({
  page,
}) => {
  await stub(page, { children: [], bookings: [] });
  await page.goto("/app");

  await expect(page.getByText("Add your first child")).toBeVisible();
  // Never a zero total or an empty list — the next step is shown instead.
  await expect(page.getByText("Nothing booked yet")).toBeVisible();
  await expect(page.getByText("Add a child profile first.")).toBeVisible();
  await expect(page.locator(".mapp-next-locked")).toBeVisible();
  await expect(page.getByText("They will appear here after your first visit.")).toBeVisible();
});

test("a failed read degrades to a retry rather than a blank page", async ({ page }) => {
  await page.route(CHILDREN, (r) => r.fulfill({ status: 500, json: {} }));
  await page.route(BOOKINGS, (r) => r.fulfill({ json: { bookings: [] } }));
  await page.route(SERVICES, (r) => r.fulfill({ json: { services: [] } }));
  await page.route(VISIT_ME, (r) => r.fulfill({ status: 404, json: {} }));
  await page.goto("/app");

  // Scoped to the dashboard's own alert — other role="alert" nodes exist.
  await expect(page.locator(".mapp-alert")).toContainText("could not be loaded");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  // The rest of the page still renders.
  await expect(page.getByText("Quick book")).toBeVisible();
});

test("mobile: bottom tabs replace the sidebar and the children row scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stub(page, { children: [NIA, LUKA], bookings: [BOOKING] });
  await page.goto("/app");

  await expect(page.locator(".mapp-tabs")).toBeVisible();
  await expect(page.locator(".mapp-side")).toBeHidden();

  // Five tabs, with the raised booking circle in the middle.
  await expect(page.locator(".mapp-tab")).toHaveCount(5);
  await expect(page.locator(".mapp-tab-circle")).toBeVisible();

  // Two children plus the add card fit the row without clipping the add card.
  const row = page.locator(".mapp-kids");
  const clipped = await row.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(clipped).toBeLessThanOrEqual(1);
});

test("desktop: the sidebar marks the current page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stub(page, { children: [NIA], bookings: [] });
  await page.goto("/app");

  const active = page.locator(".mapp-side-item.is-active");
  await expect(active).toHaveCount(1);
  await expect(active).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".mapp-tabs")).toBeHidden();
  // Exactly one top bar — the global header is suppressed inside the app shell.
  await expect(page.locator("header")).toHaveCount(1);
});
