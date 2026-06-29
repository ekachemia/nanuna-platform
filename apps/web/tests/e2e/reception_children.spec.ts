import { expect, test } from "@playwright/test";

/**
 * Reception desk — manage a child profile on a mother's behalf
 * (us_reception_manage_child) — behavior-over-snapshot. Network is stubbed via
 * page.route at /console/children. Covers: AC-1 (confirm mother → create on her
 * behalf, motherId sent, attribution shown), AC-3 (same required + sensitive
 * fields), AC-4/EDGE-5 (a 403 from the guard redirects to /403, never painting
 * mother data), EDGE-1/EDGE-2 (confirm-before-act gate + mother_not_found), AC-5
 * (archive confirmation, in-care block), and the sensitive-data-not-in-URL/title
 * gate (§M+2).
 */

const MOTHER = "11111111-1111-1111-1111-111111111111";
const CHILD = {
  id: "c1",
  motherId: MOTHER,
  name: "Nino",
  dateOfBirth: "2022-05-01",
  allergies: "peanuts",
  medicalNotes: null,
  specialNeeds: null,
  preferences: null,
  photoUrl: null,
  archivedAt: null,
  createdAt: "2026-06-29T00:00:00Z",
  updatedAt: "2026-06-29T00:00:00Z",
};

const CREATE = (u: URL) => u.pathname.endsWith("/v1/profiles/reception/children");
const ARCHIVE = (u: URL) => /\/v1\/profiles\/reception\/children\/[^/]+\/archive$/.test(u.pathname);
const CHILD_BY_ID = (u: URL) =>
  /\/v1\/profiles\/reception\/children\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/archive");

async function confirmMother(page: import("@playwright/test").Page) {
  await page.goto("/console/children");
  await page.getByLabel("Mother ID", { exact: true }).fill(MOTHER);
  await page.getByRole("button", { name: "Confirm" }).click();
}

test.describe("/console/children (reception desk)", () => {
  test("attribution_indicator_is_visible_on_load", async ({ page }) => {
    await page.goto("/console/children");
    // The on-behalf attribution chip makes clear the change is recorded as the
    // operator, on the mother's behalf (D-1, §M+2).
    await expect(page.getByText("on the mother’s behalf", { exact: false })).toBeVisible();
  });

  test("edge1_requires_confirming_a_mother_before_managing", async ({ page }) => {
    await page.goto("/console/children");
    await expect(page.getByRole("heading", { name: "Select a mother" })).toBeVisible();
    // Cannot reach the manage actions without confirming a valid mother first.
    await expect(page.getByRole("button", { name: "Add a child" })).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText("Mother ID is required.")).toBeVisible();
  });

  test("ac1_create_on_behalf_sends_motherId_and_shows_confirmation", async ({ page }) => {
    let sentBody: Record<string, unknown> | null = null;
    await page.route(CREATE, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      sentBody = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: CHILD });
    });
    await confirmMother(page);
    await page.getByRole("button", { name: "Add a child" }).click();
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.getByText("Child added on the mother's behalf")).toBeVisible();
    // The CONFIRMED target motherId is sent; there is NO actorId field (EDGE-4).
    expect(sentBody!.motherId).toBe(MOTHER);
    expect("actorId" in sentBody!).toBe(false);
  });

  test("ac3_form_offers_required_and_sensitive_fields", async ({ page }) => {
    await confirmMother(page);
    await page.getByRole("button", { name: "Add a child" }).click();
    await expect(page.getByLabel("Child's name", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Date of birth", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Allergies", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Medical notes", { exact: true })).toBeVisible();
    // The sensitivity notice is present (sensitive health data, §M+2).
    await expect(page.getByText("sensitive health data", { exact: false })).toBeVisible();
  });

  test("edge2_mother_not_found_shows_inline_notice_and_stays_on_form", async ({ page }) => {
    await page.route(CREATE, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({ status: 409, json: { status: "mother_not_found" } });
    });
    await confirmMother(page);
    await page.getByRole("button", { name: "Add a child" }).click();
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("No mother account was found for that ID.")).toBeVisible();
    await expect(page.getByText("Child added on the mother's behalf")).toHaveCount(0);
  });

  test("ac4_non_operator_403_redirects_to_403_and_never_paints_data", async ({ page }) => {
    await page.route(CREATE, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({ status: 403, json: { status: "forbidden" } });
    });
    await confirmMother(page);
    await page.getByRole("button", { name: "Add a child" }).click();
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Child added on the mother's behalf")).toHaveCount(0);
  });

  test("ac5_archive_confirmation_then_archived", async ({ page }) => {
    await page.route(CHILD_BY_ID, async (route) => {
      // The edit-load no-op PATCH resolves the managed child.
      await route.fulfill({ status: 200, json: CHILD });
    });
    await page.route(ARCHIVE, async (route) => {
      await route.fulfill({
        status: 200,
        json: { status: "archived", childId: "c1", archivedAt: "2026-06-29T00:00:00Z" },
      });
    });
    await confirmMother(page);
    await page.getByRole("button", { name: "Edit an existing child" }).click();
    await page.getByLabel("Child ID", { exact: true }).fill("c1");
    await page.getByRole("button", { name: "Load" }).click();
    await page.getByRole("button", { name: "Archive profile" }).click();
    // Confirm-before-act gate, then archive.
    await expect(page.getByRole("heading", { name: "Archive this profile?" })).toBeVisible();
    await page.getByRole("button", { name: "Yes, archive" }).click();
    await expect(page.getByText("Profile archived")).toBeVisible();
  });

  test("ac5_in_care_archive_is_blocked", async ({ page }) => {
    await page.route(CHILD_BY_ID, async (route) => {
      await route.fulfill({ status: 200, json: CHILD });
    });
    await page.route(ARCHIVE, async (route) => {
      await route.fulfill({
        status: 200,
        json: { status: "child_in_care", childId: "c1", archivedAt: null },
      });
    });
    await confirmMother(page);
    await page.getByRole("button", { name: "Edit an existing child" }).click();
    await page.getByLabel("Child ID", { exact: true }).fill("c1");
    await page.getByRole("button", { name: "Load" }).click();
    await page.getByRole("button", { name: "Archive profile" }).click();
    await page.getByRole("button", { name: "Yes, archive" }).click();
    await expect(page.getByRole("heading", { name: "This child can't be archived" })).toBeVisible();
    await expect(page.getByText("Profile archived")).toHaveCount(0);
  });

  test("sensitive_data_is_never_placed_in_the_url_or_title", async ({ page }) => {
    await page.route(CREATE, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({ status: 201, json: CHILD });
    });
    await confirmMother(page);
    await page.getByRole("button", { name: "Add a child" }).click();
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByLabel("Allergies", { exact: true }).fill("peanuts");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Child added on the mother's behalf")).toBeVisible();
    // Sensitive health data must never leak into the URL or the document title (§M+2).
    expect(page.url()).not.toContain("peanuts");
    expect(await page.title()).not.toContain("peanuts");
    expect(page.url()).toContain("/console/children");
  });
});
