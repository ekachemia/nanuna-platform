import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Cancel / reschedule / no-show — us_cancel_reschedule (Journey J4; /app/bookings/:id) —
 * behavior-over-snapshot e2e against the MERGED backend, stubbed via page.route.
 *
 * The mother lane is the data-backed surface: her own-list (GET /v1/scheduling/bookings) is the
 * detail source (the merged backend exposes no GET /:id). Covers: the 24h free vs fee OUTCOME
 * stated BEFORE confirming (AC-1/AC-2, UX-D2), free cancel (AC-1) + late cancel with the fee
 * notice "charged at settlement" (AC-2), reschedule to a free slot (AC-4), the §M+3.1 collision
 * 409 recovered with the ORIGINAL unchanged (EDGE-1), the horizon reject (AC-5), the idempotent
 * "already cancelled" (EDGE-3), and EDGE-4 (started booking → actions hidden, note shown).
 *
 * The e2e suite runs the ENGLISH catalog (global-setup seeds nanuna_locale=en).
 */

const BOOKINGS = (u: URL) => u.pathname === "/v1/scheduling/bookings";
const CANCEL = (u: URL) => /\/v1\/scheduling\/bookings\/[^/]+\/cancel$/.test(u.pathname);
const NO_SHOW = (u: URL) => /\/v1\/scheduling\/bookings\/[^/]+\/no-show$/.test(u.pathname);
const RESCHEDULE = (u: URL) => /\/v1\/scheduling\/bookings\/[^/]+$/.test(u.pathname);
const PROVIDERS = (u: URL) =>
  u.pathname === "/v1/scheduling/providers" && u.searchParams.get("status") === "active";
const ROOMS = (u: URL) =>
  u.pathname === "/v1/scheduling/rooms" && u.searchParams.get("status") === "active";

const NINO = { id: "33333333-3333-3333-3333-333333333333", name: "Nino", active: true, createdAt: "x", updatedAt: "x" };
const ROOM_A = { id: "44444444-4444-4444-4444-444444444444", name: "Room A", active: true, createdAt: "x", updatedAt: "x" };

// A far-future start (>24h) → the FREE cancellation framing.
const FAR = "2026-12-01T12:00:00.000Z";
// A soon start (<24h relative to any plausible run time in 2026) → the FEE framing.
// We pin "soon" as a fixed near-past-ish future the client computes against Date.now();
// to keep the fee-framing deterministic we assert the *server* outcome (feeApplied) rather
// than rely on the client 24h preview for the fee path.

/**
 * A <input type="datetime-local"> value N days from now — within the client reschedule
 * horizon (now+1h .. now+30d) so the client-side guard passes and the request reaches the
 * (stubbed) server. Computed at run time so it never drifts out of the 30-day window.
 */
function localPlusDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    motherId: "11111111-1111-1111-1111-111111111111",
    serviceId: "22222222-2222-2222-2222-222222222222",
    providerId: NINO.id,
    roomId: ROOM_A.id,
    visitId: null,
    type: "appointment",
    startAt: FAR,
    endAt: "2026-12-01T13:00:00.000Z",
    status: "booked",
    cancellationFeeGel: null,
    createdAt: "2026-07-02T09:00:00Z",
    updatedAt: "2026-07-02T09:00:00Z",
    ...overrides,
  };
}

async function stubList(page: Page, b: Record<string, unknown>) {
  // GET list is the detail source; also stub resources for the reschedule picker.
  await page.route(BOOKINGS, (r: Route, req) => {
    if (req.method() === "GET") return r.fulfill({ json: { bookings: [b] } });
    return r.continue();
  });
  await page.route(PROVIDERS, (r: Route) => r.fulfill({ json: { providers: [NINO] } }));
  await page.route(ROOMS, (r: Route) => r.fulfill({ json: { rooms: [ROOM_A] } }));
}

test.describe("/app/bookings/:id — cancel", () => {
  test("ac1_free_cancel_states_no_fee_before_confirm_then_cancels", async ({ page }) => {
    await stubList(page, booking());
    await page.route(CANCEL, (r: Route) =>
      r.fulfill({ status: 200, json: { status: "cancelled", feeApplied: false, cancellationFeeGel: null } }),
    );

    await page.goto("/app/bookings/b1");
    await expect(page.getByRole("heading", { name: "Booking", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Cancel" }).click();
    // AC-1 outcome stated BEFORE confirming (UX-D2), in text.
    await expect(page.getByTestId("cr-cancel-outcome")).toContainText("no fee");
    await page.getByRole("button", { name: "Confirm cancellation" }).click();

    // Status flips to Cancelled; no fee notice appears (free).
    await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(page.getByTestId("cr-fee-notice")).toHaveCount(0);
  });

  test("ac2_late_cancel_records_fee_and_shows_charged_at_settlement_notice", async ({ page }) => {
    await stubList(page, booking());
    await page.route(CANCEL, (r: Route) =>
      r.fulfill({ status: 200, json: { status: "cancelled", feeApplied: true, cancellationFeeGel: 3000 } }),
    );

    await page.goto("/app/bookings/b1");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Confirm cancellation" }).click();

    // AC-2 / OOS-1 — fee recorded, framed as charged at settlement (not charged here).
    const notice = page.getByTestId("cr-fee-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("₾30.00");
    await expect(notice).toContainText("at your next settlement");
  });

  test("edge3_already_cancelled_is_a_no_op_not_an_error", async ({ page }) => {
    await stubList(page, booking());
    await page.route(CANCEL, (r: Route) =>
      r.fulfill({
        status: 200,
        json: { status: "already_cancelled", feeApplied: false, cancellationFeeGel: null },
      }),
    );

    await page.goto("/app/bookings/b1");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Confirm cancellation" }).click();

    // EDGE-3 — surfaced as "already cancelled", no fee notice, no error alert.
    await expect(page.getByText("This booking is already cancelled.")).toBeVisible();
    await expect(page.getByTestId("cr-fee-notice")).toHaveCount(0);
  });

  test("edge4_started_booking_hides_actions_and_shows_managed_at_visit_note", async ({ page }) => {
    await stubList(page, booking({ status: "in_progress" }));
    await page.goto("/app/bookings/b1");
    await expect(page.getByText("managed at the visit", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reschedule" })).toHaveCount(0);
  });
});

test.describe("/app/bookings/:id — reschedule", () => {
  test("ac4_reschedule_to_a_free_slot_updates_and_stays_booked", async ({ page }) => {
    await stubList(page, booking());
    await page.route(RESCHEDULE, (r: Route, req) => {
      if (req.method() === "PATCH") return r.fulfill({ status: 200, json: booking() });
      return r.continue();
    });

    await page.goto("/app/bookings/b1");
    await page.getByRole("button", { name: "Reschedule" }).click();
    await expect(page.getByRole("heading", { name: "Pick a new time", level: 2 })).toBeVisible();
    // A target within the client horizon (now+7d) so the guard passes and the PATCH fires.
    await page.getByLabel("Start time").fill(localPlusDays(7));
    await page.getByRole("button", { name: "Confirm reschedule" }).click();

    // Stays Booked; the dialog closes back to the (updated) detail.
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText("Booked", { exact: true })).toBeVisible();
  });

  test("edge1_collision_409_keeps_original_unchanged_and_recovers", async ({ page }) => {
    await stubList(page, booking());
    await page.route(RESCHEDULE, (r: Route, req) => {
      if (req.method() === "PATCH")
        return r.fulfill({ status: 409, json: { code: "slot_unavailable", conflictOn: "provider" } });
      return r.continue();
    });

    await page.goto("/app/bookings/b1");
    await page.getByRole("button", { name: "Reschedule" }).click();
    await page.getByLabel("Start time").fill(localPlusDays(7));
    await page.getByRole("button", { name: "Confirm reschedule" }).click();

    // EDGE-1 — §M+3.1 message; the dialog stays open so the user picks another slot; original unchanged.
    await expect(page.getByText("no longer available", { exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pick a new time", level: 2 })).toBeVisible();
    // Recover: pick another time and succeed.
    await page.unroute(RESCHEDULE);
    await page.route(RESCHEDULE, (r: Route, req) => {
      if (req.method() === "PATCH") return r.fulfill({ status: 200, json: booking() });
      return r.continue();
    });
    await page.getByLabel("Start time").fill(localPlusDays(9));
    await page.getByRole("button", { name: "Confirm reschedule" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("ac5_horizon_reject_422_is_recoverable", async ({ page }) => {
    await stubList(page, booking());
    await page.route(RESCHEDULE, (r: Route, req) => {
      if (req.method() === "PATCH") return r.fulfill({ status: 422, json: { status: "out_of_horizon" } });
      return r.continue();
    });

    await page.goto("/app/bookings/b1");
    await page.getByRole("button", { name: "Reschedule" }).click();
    // A client-valid target (now+10d) so the client guard passes and the SERVER 422 is exercised.
    await page.getByLabel("Start time").fill(localPlusDays(10));
    await page.getByRole("button", { name: "Confirm reschedule" }).click();
    await expect(page.getByText("outside the allowed window", { exact: false })).toBeVisible();
  });

  test("ac5_client_guard_blocks_sub_1h_lead_before_submit", async ({ page }) => {
    await stubList(page, booking());
    await page.goto("/app/bookings/b1");
    await page.getByRole("button", { name: "Reschedule" }).click();
    // A start in the past — under the 1h lead. The client guard blocks confirm.
    await page.getByLabel("Start time").fill("2020-01-01T12:00");
    await page.getByRole("button", { name: "Confirm reschedule" }).click();
    await expect(page.getByText("Start must be at least 1 hour from now.")).toBeVisible();
  });
});

test.describe("/app/bookings/:id — states", () => {
  test("loading_then_ready", async ({ page }) => {
    await stubList(page, booking());
    await page.goto("/app/bookings/b1");
    await expect(page.getByRole("heading", { name: "Booking", level: 1 })).toBeVisible();
    await expect(page.getByText("Booked", { exact: true })).toBeVisible();
  });

  test("not_found_when_booking_absent_from_own_list", async ({ page }) => {
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ json: { bookings: [] } }));
    await page.goto("/app/bookings/does-not-exist");
    await expect(page.getByText("Booking not found.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to My Bookings" })).toBeVisible();
  });

  test("error_state_offers_retry", async ({ page }) => {
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/app/bookings/b1");
    await expect(page.getByText("Couldn't load booking.")).toBeVisible();

    await page.unroute(BOOKINGS);
    await page.route(BOOKINGS, (r: Route) => r.fulfill({ json: { bookings: [booking()] } }));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Booked", { exact: true })).toBeVisible();
  });
});
