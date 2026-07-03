import { expect, test, type Route } from "@playwright/test";

/**
 * Caregiver dashboard (role: nanuna) — us_nanuna_dashboard, app_map J5:
 *   AC-1/EDGE-4 dashboard lists only her assigned in_care children (server-scoped)
 *   EDGE-1 no assignments → clean empty state (not an error, no leak)
 *   AC-2 care card surfaces allergies / medical / special-needs / preferences
 *   AC-3/EDGE-3 IDOR: a non-assigned :childId → inline "no longer in your care", NO data
 *   EDGE-2 released mid-session: log-activity save refused (403) → returned to dashboard
 *   AC-4 log a care note → success confirmation + appears in the recent-entries feed
 *   AC-4 empty note → inline validation, no request
 *   AC-5 no billing anywhere on the caregiver surface
 * behavior-over-snapshot; stubs the merged backend childcare dashboard endpoints via
 * page.route. Every read/write is scoped server-side by the session (§3); the FE never
 * sends a caregiver id. A denial (403) never paints sensitive child data.
 */

const CHILD_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const CHILD_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const NANUNA = "cccccccc-cccc-cccc-cccc-cccccccccccc";

const DASHBOARD = (u: URL) => u.pathname.endsWith("/v1/childcare/dashboard");
const CARD = (u: URL) => u.pathname.endsWith(`/v1/childcare/dashboard/child/${CHILD_A}`);
const CARD_B = (u: URL) => u.pathname.endsWith(`/v1/childcare/dashboard/child/${CHILD_B}`);
const FEED = (u: URL) =>
  u.pathname.endsWith(`/v1/childcare/dashboard/child/${CHILD_A}/activity`);
const LOG = (u: URL) => u.pathname.endsWith("/v1/childcare/activity");

function dashChild(over: Record<string, unknown> = {}) {
  return {
    childId: CHILD_A,
    custodyId: "cust-1",
    name: "Nino",
    ageYears: 3,
    photoUrl: null,
    inCareSince: "2026-07-03T09:00:00Z",
    safetyFlags: { hasAllergies: true, hasMedical: false, hasSpecialNeeds: false },
    ...over,
  };
}

const CARD_A_JSON = {
  childId: CHILD_A,
  name: "Nino",
  ageYears: 3,
  photoUrl: null,
  allergies: "Peanuts",
  medicalNotes: "Asthma inhaler in bag",
  specialNeeds: null,
  preferences: "Naps at 1pm",
  inCareSince: "2026-07-03T09:00:00Z",
};

test.describe("/caregiver — caregiver dashboard", () => {
  test("ac1_edge4_lists_only_her_assigned_in_care_children_with_safety_badges", async ({ page }) => {
    await page.route(DASHBOARD, (route) =>
      route.fulfill({
        status: 200,
        json: {
          children: [
            dashChild(),
            dashChild({ childId: CHILD_B, custodyId: "cust-2", name: "Ana", ageYears: 5 }),
          ],
        },
      }),
    );

    await page.goto("/caregiver");
    await expect(
      page.getByRole("heading", { name: "My children in care", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Nino/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ana/ })).toBeVisible();
    // AC-2 glanceable safety badge on the card (allergy) — icon + TEXT.
    await expect(page.getByText("Allergy").first()).toBeVisible();
    // AC-5 — no billing/money surface anywhere on the caregiver dashboard.
    await expect(page.getByText(/wallet|invoice|balance|payment|₾|GEL/i)).toHaveCount(0);
  });

  test("safety_badges_are_scoped_to_set_flags_only (icon+text, none when all clear)", async ({ page }) => {
    // Equivalence classes for the safety-flag partition: a child with only the
    // allergy flag set shows exactly the Allergy badge (icon+TEXT, WCAG AA / ux DL-2);
    // a child with all flags clear shows NO badge at all (the `shown.length === 0`
    // branch) — a false flag must never surface a badge for a child who has none.
    await page.route(DASHBOARD, (route) =>
      route.fulfill({
        status: 200,
        json: {
          children: [
            dashChild({
              name: "Nino",
              safetyFlags: { hasAllergies: true, hasMedical: false, hasSpecialNeeds: false },
            }),
            dashChild({
              childId: CHILD_B,
              custodyId: "cust-2",
              name: "Ana",
              safetyFlags: { hasAllergies: false, hasMedical: false, hasSpecialNeeds: false },
            }),
          ],
        },
      }),
    );

    await page.goto("/caregiver");
    await expect(page.getByRole("link", { name: /Nino/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ana/ })).toBeVisible();
    // Exactly one Allergy badge across the list (Nino's) — Ana (all-clear) shows none.
    // Badge is icon + TEXT in one pill (⚠️ Allergy), so match the label substring.
    await expect(page.getByText(/Allergy/)).toHaveCount(1);
    // No medical / special-needs badges surfaced for either child (flags are false).
    await expect(page.getByText(/Medical/)).toHaveCount(0);
    await expect(page.getByText(/Special needs/)).toHaveCount(0);
  });

  test("edge1_empty_state_when_no_children_in_care", async ({ page }) => {
    await page.route(DASHBOARD, (route) =>
      route.fulfill({ status: 200, json: { children: [] } }),
    );
    await page.goto("/caregiver");
    await expect(page.getByText("No children in your care right now")).toBeVisible();
    // It is a calm empty state, NOT an error/retry.
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("dashboard_error_shows_retry_then_recovers", async ({ page }) => {
    await page.route(DASHBOARD, (route) => route.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto("/caregiver");
    await expect(page.getByText("Couldn't load your children.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    await page.unroute(DASHBOARD);
    await page.route(DASHBOARD, (route) =>
      route.fulfill({ status: 200, json: { children: [dashChild()] } }),
    );
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("link", { name: /Nino/ })).toBeVisible();
  });

  test("ac3_non_caregiver_403_on_dashboard_redirects_to_403_never_paints", async ({ page }) => {
    await page.route(DASHBOARD, (route) =>
      route.fulfill({ status: 403, json: { status: "forbidden" } }),
    );
    await page.goto("/caregiver");
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Nino")).toHaveCount(0);
  });
});

test.describe("/caregiver/child/:childId — care card + log activity", () => {
  async function stubCard(page: import("@playwright/test").Page) {
    await page.route(CARD, (route) => route.fulfill({ status: 200, json: CARD_A_JSON }));
    await page.route(FEED, (route) => route.fulfill({ status: 200, json: { entries: [] } }));
  }

  test("ac2_care_card_surfaces_sensitive_safety_data", async ({ page }) => {
    await stubCard(page);
    await page.goto(`/caregiver/child/${CHILD_A}`);

    await expect(page.getByRole("heading", { name: "Nino", level: 1 })).toBeVisible();
    // AC-2 — the safety-critical sections + values are shown.
    await expect(page.getByRole("heading", { name: "Allergies" })).toBeVisible();
    await expect(page.getByText("Peanuts")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Medical notes" })).toBeVisible();
    await expect(page.getByText("Asthma inhaler in bag")).toBeVisible();
    // A blank field reads as "none recorded", not empty.
    await expect(page.getByText("No special needs recorded")).toBeVisible();
    // AC-5 — no billing anywhere on the care card.
    await expect(page.getByText(/wallet|invoice|balance|payment|₾|GEL/i)).toHaveCount(0);
  });

  test("ac3_edge3_idor_non_assigned_child_shows_inline_not_yours_no_data", async ({ page }) => {
    // A guessed / non-assigned id → 403 with NO data. Handled INLINE (calm notice),
    // NOT a bounce to /403 (ux EDGE-2/EDGE-3).
    await page.route(CARD_B, (route) => route.fulfill({ status: 403, json: { status: "forbidden" } }));
    await page.route((u) => u.pathname.endsWith(`/child/${CHILD_B}/activity`), (route) =>
      route.fulfill({ status: 403, json: { status: "forbidden" } }),
    );
    await page.goto(`/caregiver/child/${CHILD_B}`);

    await expect(page.getByRole("heading", { name: "This child is no longer in your care" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to dashboard" })).toBeVisible();
    // No sensitive data painted, and no bounce to the shared /403 screen.
    await expect(page).not.toHaveURL(/\/403$/);
    await expect(page.getByText("Peanuts")).toHaveCount(0);
  });

  test("ac4_log_a_care_note_shows_confirmation_and_appears_in_feed", async ({ page }) => {
    await stubCard(page);
    await page.route(LOG, (route: Route) => {
      if (route.request().method() === "POST") {
        // §3 — only childId + note travel; the author is server-resolved.
        expect(JSON.parse(route.request().postData() ?? "{}")).toEqual({
          childId: CHILD_A,
          note: "Fed lunch",
        });
        return route.fulfill({
          status: 201,
          json: {
            id: "act-1",
            childId: CHILD_A,
            nanunaId: NANUNA,
            note: "Fed lunch",
            createdAt: "2026-07-03T12:00:00Z",
          },
        });
      }
      return route.fallback();
    });

    await page.goto(`/caregiver/child/${CHILD_A}`);
    await expect(page.getByText("No activity logged yet")).toBeVisible();

    await page.getByLabel("Note").fill("Fed lunch");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.getByText("Activity saved")).toBeVisible();
    // The new entry shows in the recent-entries feed.
    await expect(page.getByText("Fed lunch")).toBeVisible();
    await expect(page.getByText("No activity logged yet")).toHaveCount(0);
  });

  test("ac4_empty_note_blocked_inline_no_request", async ({ page }) => {
    await stubCard(page);
    let posted = false;
    await page.route(LOG, (route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 201, json: {} });
    });

    await page.goto(`/caregiver/child/${CHILD_A}`);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Add a note before saving")).toBeVisible();
    expect(posted).toBe(false);
  });

  test("edge2_released_before_save_refuses_and_returns_to_dashboard", async ({ page }) => {
    await stubCard(page);
    // The child is released between opening the card and saving → the save 403s.
    await page.route(LOG, (route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      }
      return route.fallback();
    });

    await page.goto(`/caregiver/child/${CHILD_A}`);
    await page.getByLabel("Note").fill("Played outside");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    // EDGE-2 — refused with a calm "no longer in your care", not an error, with a way back.
    await expect(page.getByRole("heading", { name: "This child is no longer in your care" })).toBeVisible();
    await expect(page.getByText("Activity saved")).toHaveCount(0);
  });

  test("care_card_error_shows_retry", async ({ page }) => {
    await page.route(CARD, (route) => route.fulfill({ status: 500, json: { message: "boom" } }));
    await page.route(FEED, (route) => route.fulfill({ status: 500, json: {} }));
    await page.goto(`/caregiver/child/${CHILD_A}`);
    await expect(page.getByText("Couldn't load this child.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});
