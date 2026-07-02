import { expect, test, type Route } from "@playwright/test";

/**
 * Mother self-service booking (us_book_appointment; /app/book, Journey J2) —
 * behavior-over-snapshot e2e against the MERGED backend, stubbed via page.route.
 *
 * Covers: the happy path browse→slot→duration→review→confirmed (AC-1/AC-3), the
 * §M+3.1 no-double-book race loser 409 → recoverable slot-unavailable notice that
 * states nothing was booked (AC-2/EDGE-1), the 422 inactive-resource recovery
 * (EDGE-2), the required UI states (loading→list, empty, error+retry), and the
 * own-bookings list (AC-6). Childcare is never gated (AC-5) — the flow shows no
 * "add a child first" interstitial.
 *
 * The e2e suite runs the ENGLISH catalog (global-setup seeds nanuna_locale=en).
 */

const SERVICES = (u: URL) =>
  u.pathname === "/v1/scheduling/services" && u.searchParams.get("status") === "active";
const PROVIDERS = (u: URL) =>
  u.pathname === "/v1/scheduling/providers" && u.searchParams.get("status") === "active";
const ROOMS = (u: URL) =>
  u.pathname === "/v1/scheduling/rooms" && u.searchParams.get("status") === "active";
const BOOKINGS = (u: URL) => u.pathname === "/v1/scheduling/bookings";

const HAIRCUT = {
  id: "22222222-2222-2222-2222-222222222222",
  name: "Haircut",
  category: "hair",
  defaultDurationMin: 45,
  priceGel: 5000, // ₾50.00
  active: true,
  createdAt: "2026-06-28T00:00:00Z",
  updatedAt: "2026-06-28T00:00:00Z",
};
const NINO = {
  id: "33333333-3333-3333-3333-333333333333",
  name: "Nino",
  category: "hair",
  active: true,
  createdAt: "x",
  updatedAt: "x",
};
const ROOM_A = {
  id: "44444444-4444-4444-4444-444444444444",
  name: "Room A",
  active: true,
  createdAt: "x",
  updatedAt: "x",
};

const BOOKING = {
  id: "b1",
  motherId: "11111111-1111-1111-1111-111111111111",
  serviceId: HAIRCUT.id,
  providerId: NINO.id,
  roomId: ROOM_A.id,
  visitId: null,
  type: "appointment",
  startAt: "2026-08-01T12:00:00.000Z",
  endAt: "2026-08-01T13:00:00.000Z",
  status: "booked",
  cancellationFeeGel: null,
  createdAt: "2026-07-02T09:00:00Z",
  updatedAt: "2026-07-02T09:00:00Z",
};

// A start ~5 days out (well within the 1h..30d horizon) as a datetime-local value.
const FUTURE_LOCAL = "2026-08-01T12:00";

async function stubForm(page: import("@playwright/test").Page) {
  await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [HAIRCUT] } }));
  await page.route(PROVIDERS, (r: Route) => r.fulfill({ json: { providers: [NINO] } }));
  await page.route(ROOMS, (r: Route) => r.fulfill({ json: { rooms: [ROOM_A] } }));
}

async function reachReview(page: import("@playwright/test").Page) {
  await page.goto("/app/book");
  // Step 1 — browse: pick the active service.
  await expect(page.getByRole("heading", { name: "Book a service", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Select" }).click();
  // Step 2 — slot: pick a start, provider, room, then continue.
  await expect(page.getByRole("heading", { name: "Pick a time", level: 1 })).toBeVisible();
  await page.getByLabel("Start time").fill(FUTURE_LOCAL);
  await page.getByLabel("Provider").selectOption(NINO.id);
  await page.getByLabel("Room").selectOption(ROOM_A.id);
  await page.getByRole("button", { name: "Continue" }).click();
  // Step 3 — duration: keep the seeded hint, go to review.
  await expect(page.getByRole("heading", { name: "How long?", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Review booking" }).click();
  await expect(page.getByRole("heading", { name: "Review & confirm", level: 1 })).toBeVisible();
}

test.describe("/app/book — mother self-service booking", () => {
  test("ac1_happy_path_browse_to_confirmed", async ({ page }) => {
    await stubForm(page);
    await page.route(BOOKINGS, (r: Route, req) => {
      if (req.method() === "POST") return r.fulfill({ status: 201, json: BOOKING });
      return r.fulfill({ json: { bookings: [] } });
    });

    await reachReview(page);
    // Price shown VAT-inclusive (tetri 5000 → ₾50.00).
    await expect(page.getByText("₾50.00", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "Confirm booking" }).click();
    // Step 5 — confirmed success screen (AC-1).
    await expect(page.getByRole("heading", { name: "You're booked!", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "View in My Bookings" })).toHaveAttribute(
      "href",
      "/app/bookings",
    );
  });

  test("ac5_childcare_optional_no_child_gate_anywhere_in_flow", async ({ page }) => {
    // AC-5 / D-4: booking is NEVER gated on a child profile. A mother with no child
    // in care completes the whole flow with no "add a child first" interstitial and
    // never leaves /app/book for a child-profile step. This pins the negative that the
    // happy path only demonstrates implicitly (charter: "never asked for a child profile").
    await stubForm(page);
    await page.route(BOOKINGS, (r: Route, req) => {
      if (req.method() === "POST") return r.fulfill({ status: 201, json: BOOKING });
      return r.fulfill({ json: { bookings: [] } });
    });

    await page.goto("/app/book");
    // At every step, no child-profile prompt/gate is present.
    const childGate = page.getByText(/child/i);
    await expect(page.getByRole("button", { name: "Select" })).toBeVisible();
    await expect(childGate).toHaveCount(0);
    await page.getByRole("button", { name: "Select" }).click();
    await page.getByLabel("Start time").fill(FUTURE_LOCAL);
    await page.getByLabel("Provider").selectOption(NINO.id);
    await page.getByLabel("Room").selectOption(ROOM_A.id);
    await expect(childGate).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Review booking" }).click();
    await expect(childGate).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm booking" }).click();

    // Reached the success screen with no child ever specified — the URL stayed on
    // /app/book throughout (no detour to a child-profile gate).
    await expect(page.getByRole("heading", { name: "You're booked!", level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/book$/);
    await expect(childGate).toHaveCount(0);
  });

  test("ac3_chosen_duration_sent_not_catalog_default", async ({ page }) => {
    await stubForm(page);
    let sentBody: { startAt?: string; endAt?: string; motherId?: string } = {};
    await page.route(BOOKINGS, (r: Route, req) => {
      if (req.method() === "POST") {
        sentBody = JSON.parse(req.postData() ?? "{}");
        return r.fulfill({ status: 201, json: BOOKING });
      }
      return r.fulfill({ json: { bookings: [] } });
    });

    await page.goto("/app/book");
    await page.getByRole("button", { name: "Select" }).click();
    await page.getByLabel("Start time").fill(FUTURE_LOCAL);
    await page.getByLabel("Provider").selectOption(NINO.id);
    await page.getByLabel("Room").selectOption(ROOM_A.id);
    await page.getByRole("button", { name: "Continue" }).click();
    // Adjust the duration to 90 (catalog hint is 45) — the window must reflect 90.
    await page.getByLabel("Duration (minutes)").fill("90");
    await page.getByRole("button", { name: "Review booking" }).click();
    await page.getByRole("button", { name: "Confirm booking" }).click();
    await expect(page.getByRole("heading", { name: "You're booked!", level: 1 })).toBeVisible();

    // 12:00 + 90min = 13:30 — the chosen window, never the 45-min catalog default (AC-3).
    expect(sentBody.startAt).toBeTruthy();
    expect(sentBody.endAt).toBeTruthy();
    const start = new Date(sentBody.startAt ?? "").getTime();
    const end = new Date(sentBody.endAt ?? "").getTime();
    expect((end - start) / 60000).toBe(90);
    // mother_id is NEVER sent (§3, AC-6).
    expect(sentBody).not.toHaveProperty("motherId");
  });

  test("ac2_slot_unavailable_409_is_recoverable_and_states_nothing_booked", async ({ page }) => {
    await stubForm(page);
    await page.route(BOOKINGS, (r: Route, req) => {
      if (req.method() === "POST")
        return r.fulfill({
          status: 409,
          json: { code: "slot_unavailable", conflictOn: "provider", message: "gone" },
        });
      return r.fulfill({ json: { bookings: [] } });
    });

    await reachReview(page);
    await page.getByRole("button", { name: "Confirm booking" }).click();

    // The recoverable notice (AC-2 / EDGE-1) — states nothing was booked, offers retry.
    await expect(page.getByText("That slot was just taken")).toBeVisible();
    await expect(page.getByText("nothing was charged or booked", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pick another slot" })).toBeVisible();

    // Recovery returns to the slot picker (not a dead end, UX-D3).
    await page.getByRole("button", { name: "Pick another slot" }).click();
    await expect(page.getByRole("heading", { name: "Pick a time", level: 1 })).toBeVisible();
  });

  test("edge2_inactive_resource_422_recovers_to_slot_picker", async ({ page }) => {
    await stubForm(page);
    await page.route(BOOKINGS, (r: Route, req) => {
      if (req.method() === "POST")
        return r.fulfill({ status: 422, json: { status: "inactive_resource" } });
      return r.fulfill({ json: { bookings: [] } });
    });

    await reachReview(page);
    await page.getByRole("button", { name: "Confirm booking" }).click();
    await expect(page.getByText("no longer available", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Pick another slot" }).click();
    await expect(page.getByRole("heading", { name: "Pick a time", level: 1 })).toBeVisible();
  });

  test("ac4_client_guard_blocks_a_sub_1h_lead_before_submit", async ({ page }) => {
    await stubForm(page);
    await page.goto("/app/book");
    await page.getByRole("button", { name: "Select" }).click();
    // A start in the past — under the 1h lead. The client guard blocks Continue.
    await page.getByLabel("Start time").fill("2020-01-01T12:00");
    await page.getByLabel("Provider").selectOption(NINO.id);
    await page.getByLabel("Room").selectOption(ROOM_A.id);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Start must be at least 1 hour from now.")).toBeVisible();
  });

  test("empty_state_when_no_active_services", async ({ page }) => {
    await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [] } }));
    await page.goto("/app/book");
    await expect(page.getByText("No services available right now.")).toBeVisible();
  });

  test("error_state_offers_retry_then_recovers", async ({ page }) => {
    await page.route(SERVICES, (r: Route) => r.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/app/book");
    await expect(page.getByText("Couldn't load services.")).toBeVisible();

    await page.unroute(SERVICES);
    await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [HAIRCUT] } }));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("button", { name: "Select" })).toBeVisible();
  });
});

test.describe("/app/bookings — my own bookings (AC-6)", () => {
  test("ac6_lists_own_bookings", async ({ page }) => {
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ json: { bookings: [BOOKING] } }));
    await page.goto("/app/bookings");
    await expect(page.getByRole("heading", { name: "My bookings", level: 1 })).toBeVisible();
    await expect(page.getByText("Booked", { exact: true })).toBeVisible();
  });

  test("empty_state_with_book_cta", async ({ page }) => {
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ json: { bookings: [] } }));
    await page.goto("/app/bookings");
    await expect(page.getByText("You don't have any bookings yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Book a service" }).first()).toBeVisible();
  });

  test("error_state_offers_retry", async ({ page }) => {
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/app/bookings");
    await expect(page.getByText("Couldn't load your bookings.")).toBeVisible();

    await page.unroute(BOOKINGS);
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ json: { bookings: [BOOKING] } }));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Booked", { exact: true })).toBeVisible();
  });
});
