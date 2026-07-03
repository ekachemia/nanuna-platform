import { expect, test, type Route } from "@playwright/test";

/**
 * Reception creates a walk-in (us_walk_in_booking; /console/bookings/new, Journey J3) —
 * behavior-over-snapshot e2e against the MERGED backend (walk-in.controller, PR #75),
 * stubbed via page.route.
 *
 * Covers: the happy path load→fill→create→confirmed (AC-1/D-1 in_progress), the §M+3.1
 * no-double-book race loser 409 → recoverable Resource-busy notice that states nothing
 * was created and clears the conflicting resource (AC-2/EDGE-1), the chosen duration on
 * the wire (AC-3), no lead/horizon control (AC-4/D-2), childcare never gated (AC-5), the
 * EDGE-2 no-free-resource notice, and the required UI states (loading→form, error+retry).
 *
 * The e2e suite runs the ENGLISH catalog (global-setup seeds nanuna_locale=en).
 */

const SERVICES = (u: URL) =>
  u.pathname === "/v1/scheduling/services" && u.searchParams.get("status") === "active";
const PROVIDERS = (u: URL) =>
  u.pathname === "/v1/scheduling/providers" && u.searchParams.get("status") === "active";
const ROOMS = (u: URL) =>
  u.pathname === "/v1/scheduling/rooms" && u.searchParams.get("status") === "active";
const WALK_IN = (u: URL) => u.pathname === "/v1/scheduling/bookings/walk-in";

const MOTHER_ID = "11111111-1111-1111-1111-111111111111";

const HAIRCUT = {
  id: "22222222-2222-2222-2222-222222222222",
  name: "Haircut",
  category: "hair",
  defaultDurationMin: 45,
  priceGel: 5000,
  active: true,
  createdAt: "x",
  updatedAt: "x",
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

const CREATED = {
  id: "w1",
  motherId: MOTHER_ID,
  serviceId: HAIRCUT.id,
  providerId: NINO.id,
  roomId: ROOM_A.id,
  visitId: null,
  type: "walk_in",
  startAt: "2026-07-02T10:00:00.000Z",
  endAt: "2026-07-02T10:45:00.000Z",
  status: "in_progress",
  cancellationFeeGel: null,
  createdAt: "2026-07-02T10:00:00Z",
  updatedAt: "2026-07-02T10:00:00Z",
};

async function stubLists(page: import("@playwright/test").Page) {
  await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [HAIRCUT] } }));
  await page.route(PROVIDERS, (r: Route) => r.fulfill({ json: { providers: [NINO] } }));
  await page.route(ROOMS, (r: Route) => r.fulfill({ json: { rooms: [ROOM_A] } }));
}

async function fillForm(page: import("@playwright/test").Page) {
  await page.getByLabel("Mother ID").fill(MOTHER_ID);
  await page.getByLabel("Service").selectOption(HAIRCUT.id);
  await page.getByLabel("Provider").selectOption(NINO.id);
  await page.getByLabel("Room").selectOption(ROOM_A.id);
}

test.describe("/console/bookings/new — reception walk-in", () => {
  test("ac1_happy_path_create_to_confirmed_in_progress", async ({ page }) => {
    await stubLists(page);
    await page.route(WALK_IN, (r: Route, req) => {
      if (req.method() === "POST") return r.fulfill({ status: 201, json: CREATED });
      return r.fallback();
    });

    await page.goto("/console/bookings/new");
    await expect(page.getByRole("heading", { name: "New walk-in", level: 1 })).toBeVisible();
    await fillForm(page);
    await page.getByRole("button", { name: "Create walk-in" }).click();

    // Confirmed screen (AC-1/D-1) — status In progress.
    await expect(page.getByRole("heading", { name: "Walk-in created", level: 1 })).toBeVisible();
    await expect(page.getByText("In progress")).toBeVisible();
    await expect(page.getByText("Nino")).toBeVisible();
    await expect(page.getByText("Room A")).toBeVisible();
  });

  test("ac3_chosen_duration_sent_and_ac4_no_lead_horizon_and_motherId_sent", async ({ page }) => {
    await stubLists(page);
    let sent: { startAt?: string; endAt?: string; motherId?: string } = {};
    await page.route(WALK_IN, (r: Route, req) => {
      if (req.method() === "POST") {
        sent = JSON.parse(req.postData() ?? "{}");
        return r.fulfill({ status: 201, json: CREATED });
      }
      return r.fallback();
    });

    await page.goto("/console/bookings/new");
    await fillForm(page);
    // Adjust the duration to 90 (catalog hint is 45) — the window must reflect 90 (AC-3).
    await page.getByLabel("Duration (minutes)").fill("90");
    await page.getByRole("button", { name: "Create walk-in" }).click();
    await expect(page.getByRole("heading", { name: "Walk-in created", level: 1 })).toBeVisible();

    expect(sent.startAt).toBeTruthy();
    expect(sent.endAt).toBeTruthy();
    const start = new Date(sent.startAt ?? "").getTime();
    const end = new Date(sent.endAt ?? "").getTime();
    // AC-3 — the chosen 90-min window, not the 45-min catalog default.
    expect((end - start) / 60000).toBe(90);
    // AC-4/D-2 — start is ~now (a sub-1h lead that the appointment flow rejects); accepted here.
    expect(start).toBeLessThanOrEqual(Date.now() + 5000);
    // D-3 — reception books FOR a chosen mother; motherId IS on the wire.
    expect(sent.motherId).toBe(MOTHER_ID);
  });

  test("ac2_resource_busy_409_is_recoverable_and_states_nothing_created", async ({ page }) => {
    await stubLists(page);
    await page.route(WALK_IN, (r: Route, req) => {
      if (req.method() === "POST")
        return r.fulfill({
          status: 409,
          json: { code: "slot_unavailable", conflictOn: "provider", message: "busy" },
        });
      return r.fallback();
    });

    await page.goto("/console/bookings/new");
    await fillForm(page);
    await page.getByRole("button", { name: "Create walk-in" }).click();

    // The recoverable notice (AC-2 / EDGE-1) — names the resource-busy case, states nothing created.
    await expect(page.getByText("That resource is busy")).toBeVisible();
    await expect(page.getByText("nothing was created", { exact: false })).toBeVisible();
    // Recovery returns to the form (not a dead end); nothing was created.
    await page.getByRole("button", { name: "Pick another" }).click();
    await expect(page.getByRole("button", { name: "Create walk-in" })).toBeVisible();
    // The conflicting provider was cleared so the operator must pick another (AC-2 recovery).
    await expect(page.getByLabel("Provider")).toHaveValue("");
  });

  test("ac5_childcare_never_gated", async ({ page }) => {
    await stubLists(page);
    await page.route(WALK_IN, (r: Route, req) => {
      if (req.method() === "POST") return r.fulfill({ status: 201, json: CREATED });
      return r.fallback();
    });
    await page.goto("/console/bookings/new");
    // No child prompt/gate anywhere in the flow (AC-5).
    await expect(page.getByText(/child/i)).toHaveCount(0);
    await fillForm(page);
    await expect(page.getByText(/child/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Create walk-in" }).click();
    await expect(page.getByRole("heading", { name: "Walk-in created", level: 1 })).toBeVisible();
    await expect(page.getByText(/child/i)).toHaveCount(0);
  });

  test("edge2_no_free_provider_blocks_creation", async ({ page }) => {
    await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [HAIRCUT] } }));
    await page.route(PROVIDERS, (r: Route) => r.fulfill({ json: { providers: [] } })); // EDGE-2
    await page.route(ROOMS, (r: Route) => r.fulfill({ json: { rooms: [ROOM_A] } }));

    await page.goto("/console/bookings/new");
    await expect(
      page.getByText("No free providers right now — pick another window or wait."),
    ).toBeVisible();
    // Create is unsatisfiable until a free provider exists (EDGE-2).
    await expect(page.getByRole("button", { name: "Create walk-in" })).toBeDisabled();
  });

  test("edge2_no_free_room_blocks_creation", async ({ page }) => {
    // Symmetric EDGE-2 branch — no free ROOM (distinct code path + i18n key from the
    // no-providers case). "every room busy" must also block creation.
    await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [HAIRCUT] } }));
    await page.route(PROVIDERS, (r: Route) => r.fulfill({ json: { providers: [NINO] } }));
    await page.route(ROOMS, (r: Route) => r.fulfill({ json: { rooms: [] } })); // EDGE-2

    await page.goto("/console/bookings/new");
    await expect(
      page.getByText("No free rooms right now — pick another window or wait."),
    ).toBeVisible();
    // Create is unsatisfiable until a free room exists (EDGE-2).
    await expect(page.getByRole("button", { name: "Create walk-in" })).toBeDisabled();
  });

  test("operator_only_route_guard_403_redirects_to_403", async ({ page }) => {
    // Operator-only route guard: a non-operator loading /console/bookings/new gets a
    // 403 {forbidden} on the active-set reads → authzFetch bounces to /403 before any
    // form renders. The backend RolesGuard + RLS are authoritative; this is the UI gate
    // (tech.md threat model). Nothing is painted on denial.
    await page.route(SERVICES, (r: Route) => r.fulfill({ status: 403, json: { status: "forbidden" } }));
    await page.route(PROVIDERS, (r: Route) => r.fulfill({ status: 403, json: { status: "forbidden" } }));
    await page.route(ROOMS, (r: Route) => r.fulfill({ status: 403, json: { status: "forbidden" } }));

    await page.goto("/console/bookings/new");
    await expect(page).toHaveURL(/\/403$/);
    // The form never rendered — no walk-in heading, no create button.
    await expect(page.getByRole("heading", { name: "New walk-in", level: 1 })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create walk-in" })).toHaveCount(0);
  });

  test("loading_then_form_and_error_retry", async ({ page }) => {
    // First load: services error → error state + retry (required UI state).
    await page.route(SERVICES, (r: Route) => r.fulfill({ status: 500, json: { message: "boom" } }));
    await page.route(PROVIDERS, (r: Route) => r.fulfill({ json: { providers: [NINO] } }));
    await page.route(ROOMS, (r: Route) => r.fulfill({ json: { rooms: [ROOM_A] } }));

    await page.goto("/console/bookings/new");
    await expect(page.getByText("Couldn't load.")).toBeVisible();

    // Retry recovers to the form.
    await page.unroute(SERVICES);
    await page.route(SERVICES, (r: Route) => r.fulfill({ json: { services: [HAIRCUT] } }));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Service")).toBeVisible();
  });

  test("d3_invalid_mother_id_blocked_client_side_before_submit", async ({ page }) => {
    await stubLists(page);
    let posted = false;
    await page.route(WALK_IN, (r: Route, req) => {
      if (req.method() === "POST") posted = true;
      return r.fulfill({ status: 201, json: CREATED });
    });

    await page.goto("/console/bookings/new");
    await page.getByLabel("Mother ID").fill("not-a-uuid");
    await page.getByLabel("Service").selectOption(HAIRCUT.id);
    await page.getByLabel("Provider").selectOption(NINO.id);
    await page.getByLabel("Room").selectOption(ROOM_A.id);
    await page.getByRole("button", { name: "Create walk-in" }).click();
    // Client guard blocks a bad id before any POST (D-3 fast feedback).
    await expect(page.getByText("Enter a valid ID.")).toBeVisible();
    expect(posted).toBe(false);
  });
});
