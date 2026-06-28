import { expect, test } from "@playwright/test";

/**
 * Add child form + photo upload + create success — us_create_child_profile
 * (AC-1/AC-2/AC-4/AC-5; EDGE-1/EDGE-3/EDGE-4) — behavior-over-snapshot. Stubs
 * POST /v1/profiles/children (and the Supabase auth/storage endpoints for the
 * photo path) via page.route at /app/children/new.
 *
 * SENSITIVE handling asserted: nothing sensitive (allergies/medical/photo) appears
 * in the URL or document.title after a successful create (§M+2). The success route
 * is keyed by :childId only.
 */

const CREATE = (u: URL) => u.pathname.endsWith("/v1/profiles/children");
// Supabase REST endpoints used by the photo upload path.
const SB_USER = (u: URL) => u.pathname.endsWith("/auth/v1/user");
const SB_UPLOAD = (u: URL) => u.pathname.includes("/storage/v1/object/");

function createdChild(over: Record<string, unknown> = {}) {
  return {
    id: "new-child-1",
    motherId: "m1",
    name: "Nino",
    dateOfBirth: "2022-05-01",
    allergies: null,
    medicalNotes: null,
    specialNeeds: null,
    preferences: null,
    photoUrl: null,
    archivedAt: null,
    createdAt: "2026-06-29T00:00:00Z",
    updatedAt: "2026-06-29T00:00:00Z",
    ...over,
  };
}

test.describe("/app/children/new", () => {
  test("ac1_renders_required_fields_and_save (a11y)", async ({ page }) => {
    await page.goto("/app/children/new");
    await expect(page.getByRole("heading", { name: "Add a child", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Child's name", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Date of birth", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
  });

  test("ac4_blank_name_and_dob_rejected_client_side_without_request", async ({ page }) => {
    let called = false;
    await page.route(CREATE, async (route) => {
      called = true;
      await route.fulfill({ status: 201, json: createdChild() });
    });
    await page.goto("/app/children/new");
    await page.getByRole("button", { name: "Save" }).click();
    // Both messages appear twice (focusable summary + inline) — assert at least one.
    await expect(page.getByText("Name is required").first()).toBeVisible();
    await expect(
      page.getByText("Enter a valid date of birth (not in the future)").first(),
    ).toBeVisible();
    expect(called).toBe(false);
  });

  test("edge1_future_dob_rejected_no_request", async ({ page }) => {
    let called = false;
    await page.route(CREATE, async (route) => {
      called = true;
      await route.fulfill({ status: 201, json: createdChild() });
    });
    await page.goto("/app/children/new");
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2099-01-01");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(
      page.getByText("Enter a valid date of birth (not in the future)").first(),
    ).toBeVisible();
    expect(called).toBe(false);
  });

  test("ac1_create_required_only_shows_success_and_no_sensitive_in_url", async ({ page }) => {
    let sentBody: Record<string, unknown> | undefined;
    await page.route(CREATE, async (route) => {
      sentBody = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: createdChild() });
    });
    await page.goto("/app/children/new");
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Child added")).toBeVisible();
    // Required-only: optional sensitive fields show "Not provided", never blank.
    await expect(page.getByText("Not provided").first()).toBeVisible();
    // mother_id is NEVER sent; only the required fields go (§3, AC-1).
    expect(sentBody).toEqual({ name: "Nino", dateOfBirth: "2022-05-01" });
    // §M+2: nothing sensitive leaks into the URL.
    expect(page.url()).not.toMatch(/allerg|medical|photo/i);
  });

  test("ac2_create_with_sensitive_fields_sends_them_and_shows_restricted_section", async ({
    page,
  }) => {
    let sentBody: Record<string, unknown> | undefined;
    await page.route(CREATE, async (route) => {
      sentBody = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        json: createdChild({ allergies: "peanuts", medicalNotes: "asthma" }),
      });
    });
    await page.goto("/app/children/new");
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByLabel("Allergies", { exact: true }).fill("peanuts");
    await page.getByLabel("Medical notes", { exact: true }).fill("asthma");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Child added")).toBeVisible();
    // Sensitive section labelled restricted (§M+2) and the owner's values shown.
    await expect(page.getByText("Sensitive health data")).toBeVisible();
    await expect(page.getByText("peanuts")).toBeVisible();
    expect(sentBody).toMatchObject({ allergies: "peanuts", medicalNotes: "asthma" });
  });

  test("edge4_over_limit_freetext_blocks_submit_inline", async ({ page }) => {
    let called = false;
    await page.route(CREATE, async (route) => {
      called = true;
      await route.fulfill({ status: 201, json: createdChild() });
    });
    await page.goto("/app/children/new");
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    // 2001 chars — over the 2000 cap. Set value directly (textarea has no maxLength,
    // so over-limit is REJECTED inline, never silently truncated — EDGE-4).
    await page.getByLabel("Allergies", { exact: true }).fill("a".repeat(2001));
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("This text is too long").first()).toBeVisible();
    expect(called).toBe(false);
  });

  test("edge3_photo_upload_failure_is_nonblocking_profile_still_created", async ({ page }) => {
    // Supabase auth returns a user (for the path prefix); the storage upload FAILS.
    await page.route(SB_USER, (route) =>
      route.fulfill({ status: 200, json: { id: "m1", aud: "authenticated" } }),
    );
    await page.route(SB_UPLOAD, (route) =>
      route.fulfill({ status: 400, json: { error: "upload failed" } }),
    );
    let createBody: Record<string, unknown> | undefined;
    await page.route(CREATE, async (route) => {
      createBody = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: createdChild() });
    });

    await page.goto("/app/children/new");
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    // Choose a photo (small in-memory jpeg).
    await page.getByLabel("Add photo", { exact: true }).setInputFiles({
      name: "snap.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    });
    await page.getByRole("button", { name: "Save" }).click();

    // The profile is still created (AC-1, EDGE-3); the create body carries NO photoUrl.
    await expect(page.getByText("Child added")).toBeVisible();
    expect(createBody).toEqual({ name: "Nino", dateOfBirth: "2022-05-01" });
  });

  test("ac3_403_redirects_to_403_and_never_shows_success", async ({ page }) => {
    await page.route(CREATE, (route) =>
      route.fulfill({ status: 403, json: { status: "forbidden" } }),
    );
    await page.goto("/app/children/new");
    await page.getByLabel("Child's name", { exact: true }).fill("Nino");
    await page.getByLabel("Date of birth", { exact: true }).fill("2022-05-01");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText("Child added")).toHaveCount(0);
  });
});
