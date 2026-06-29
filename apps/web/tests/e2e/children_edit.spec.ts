import { expect, test } from "@playwright/test";

/**
 * Edit child form + Child profile view + Archive flows — us_edit_child_profile
 * (Edit child form, Child profile view, Archive confirmation, Archive-blocked
 * notice, Archived state indicator flat screens; AC-1/AC-3/AC-4/AC-5,
 * EDGE-1/EDGE-2/EDGE-3/EDGE-4) — behavior-over-snapshot.
 *
 * The merged backend exposes NO single-child GET, so the profile view + edit form
 * resolve a child from the owner's active list (GET /v1/profiles/children). Edit
 * PATCHes /v1/profiles/children/:id; archive POSTs /v1/profiles/children/:id/archive.
 * All stubs are page.route, matched on method + path so the LIST read and the
 * PATCH/POST writes never collide. Assertions wait on user-observable conditions
 * (web-first `toBeVisible`/`toHaveURL`), never on sleeps.
 *
 * SENSITIVE handling asserted: no sensitive field (allergies/medical/photo) ever
 * appears in the URL or document.title; the childId path segment is the opaque uuid.
 */

const CHILD_ID = "c1";

// GET .../v1/profiles/children  — the active list (source for getChild).
const LIST = (u: URL) =>
  u.pathname.endsWith("/v1/profiles/children");
// PATCH/GET on a single child — .../v1/profiles/children/:id (NOT /archive).
const CHILD = (u: URL) =>
  u.pathname.endsWith(`/v1/profiles/children/${CHILD_ID}`);
// POST .../v1/profiles/children/:id/archive
const ARCHIVE = (u: URL) =>
  u.pathname.endsWith(`/v1/profiles/children/${CHILD_ID}/archive`);

function child(over: Record<string, unknown> = {}) {
  return {
    id: CHILD_ID,
    motherId: "m1",
    name: "Nino",
    dateOfBirth: "2022-05-01",
    allergies: "peanuts",
    medicalNotes: null,
    specialNeeds: null,
    preferences: "naps at 1pm",
    photoUrl: null,
    archivedAt: null,
    createdAt: "2026-06-29T00:00:00Z",
    updatedAt: "2026-06-29T00:00:00Z",
    ...over,
  };
}

/** Stub the active-list read so getChild resolves CHILD_ID. */
async function stubList(page: import("@playwright/test").Page, c = child()) {
  await page.route(LIST, (route) => {
    // Only fulfil the bare list GET; let single-child / archive routes match their
    // own handlers (they are registered after and are more specific by path).
    const url = new URL(route.request().url());
    if (CHILD(url) || ARCHIVE(url)) return route.fallback();
    return route.fulfill({ status: 200, json: { children: [c] } });
  });
}

test.describe("/app/children/:id/edit", () => {
  test("ac1_edit_form_is_prefilled_from_the_childs_current_values", async ({ page }) => {
    await stubList(page);
    await page.goto(`/app/children/${CHILD_ID}/edit`);

    await expect(page.getByRole("heading", { name: "Edit profile", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Child's name", { exact: true })).toHaveValue("Nino");
    await expect(page.getByLabel("Date of birth", { exact: true })).toHaveValue("2022-05-01");
    // Sensitive value is shown to the owner, pre-filled (AC-1) under the form.
    await expect(page.getByLabel("Allergies", { exact: true })).toHaveValue("peanuts");
    await expect(page.getByLabel("Preferences", { exact: true })).toHaveValue("naps at 1pm");
    await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
  });

  test("ac1_changing_a_field_and_saving_patches_only_the_change_and_routes_back_to_view", async ({
    page,
  }) => {
    await stubList(page);
    let sentBody: Record<string, unknown> | undefined;
    await page.route(CHILD, async (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      sentBody = route.request().postDataJSON();
      await route.fulfill({ status: 200, json: child({ preferences: "naps at 2pm" }) });
    });

    await page.goto(`/app/children/${CHILD_ID}/edit`);
    const prefs = page.getByLabel("Preferences", { exact: true });
    await prefs.fill("naps at 2pm");
    await page.getByRole("button", { name: "Save changes" }).click();

    // Routes back to the read view (AC-1) — the opaque childId, no /edit suffix.
    await expect(page).toHaveURL(new RegExp(`/app/children/${CHILD_ID}$`));
    await expect(page.getByRole("heading", { name: "Nino", level: 1 })).toBeVisible();
    // Only the changed field is PATCHed; mother_id is NEVER sent (§3, AC-1).
    expect(sentBody).toEqual({ preferences: "naps at 2pm" });
    // §M+2: nothing sensitive leaks into the URL.
    expect(page.url()).not.toMatch(/allerg|medical|photo|peanut/i);
  });

  test("ac1_invalid_merged_result_clear_name_blocks_save_with_inline_error_no_request", async ({
    page,
  }) => {
    await stubList(page);
    let called = false;
    await page.route(CHILD, async (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      called = true;
      await route.fulfill({ status: 200, json: child() });
    });

    await page.goto(`/app/children/${CHILD_ID}/edit`);
    await page.getByLabel("Child's name", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Name is required").first()).toBeVisible();
    // Stays on the edit route; no PATCH was issued (AC-1 — no write on invalid).
    await expect(page).toHaveURL(new RegExp(`/app/children/${CHILD_ID}/edit$`));
    expect(called).toBe(false);
  });

  test("edge3_no_change_save_shows_a_neutral_message_and_issues_no_request", async ({ page }) => {
    await stubList(page);
    let called = false;
    await page.route(CHILD, async (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      called = true;
      await route.fulfill({ status: 200, json: child() });
    });

    await page.goto(`/app/children/${CHILD_ID}/edit`);
    // Save without touching anything → true no-op (no PATCH).
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("You haven't made any changes.")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/app/children/${CHILD_ID}/edit$`));
    expect(called).toBe(false);
  });

  test("edge4_clearing_a_previously_set_sensitive_field_patches_explicit_null", async ({ page }) => {
    await stubList(page);
    let sentBody: Record<string, unknown> | undefined;
    await page.route(CHILD, async (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      sentBody = route.request().postDataJSON();
      await route.fulfill({ status: 200, json: child({ allergies: null }) });
    });

    await page.goto(`/app/children/${CHILD_ID}/edit`);
    // allergies was "peanuts" — blank it. EDGE-4: a meaningful audited clear, sent
    // as explicit null, NOT omitted.
    await page.getByLabel("Allergies", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page).toHaveURL(new RegExp(`/app/children/${CHILD_ID}$`));
    expect(sentBody).toEqual({ allergies: null });
  });

  test("edge1_a_not_owned_or_archived_child_resolves_to_a_neutral_not_found_no_disclosure", async ({
    page,
  }) => {
    // Active list does not contain CHILD_ID → getChild returns not_found, no
    // enumeration of whether it is archived / never existed / not hers (EDGE-1).
    await page.route(LIST, (route) => route.fulfill({ status: 200, json: { children: [] } }));
    await page.goto(`/app/children/${CHILD_ID}/edit`);

    await expect(page.getByRole("heading", { name: "Profile not found" })).toBeVisible();
    // Nothing about any other child is revealed.
    await expect(page.getByText("Nino")).toHaveCount(0);
  });

  test("error_state_shows_retry_then_recovers", async ({ page }) => {
    await page.route(LIST, (route) => route.fulfill({ status: 500, json: { message: "boom" } }));
    await page.goto(`/app/children/${CHILD_ID}/edit`);
    await expect(page.getByText("Couldn't load this profile.")).toBeVisible();

    await page.unroute(LIST);
    await stubList(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Child's name", { exact: true })).toHaveValue("Nino");
  });
});

test.describe("/app/children/:id (profile view + archive)", () => {
  test("ac3_archive_confirm_then_success_routes_back_to_the_active_list", async ({ page }) => {
    await stubList(page);
    let archiveCalled = false;
    await page.route(ARCHIVE, async (route) => {
      archiveCalled = true;
      await route.fulfill({
        status: 200,
        json: { status: "archived", childId: CHILD_ID, archivedAt: "2026-06-29T00:00:00Z" },
      });
    });

    await page.goto(`/app/children/${CHILD_ID}`);
    await page.getByRole("button", { name: "Archive profile" }).click();
    // Confirmation dialog (AC-3) explains soft-delete; requires explicit confirm.
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Yes, archive" }).click();

    // archived → back to the active children list (the child drops out, AC-4).
    await expect(page).toHaveURL(/\/app\/children$/);
    expect(archiveCalled).toBe(true);
  });

  test("ac3_cancel_in_the_confirm_dialog_does_not_archive", async ({ page }) => {
    await stubList(page);
    let archiveCalled = false;
    await page.route(ARCHIVE, async (route) => {
      archiveCalled = true;
      await route.fulfill({ status: 200, json: { status: "archived", childId: CHILD_ID, archivedAt: "x" } });
    });

    await page.goto(`/app/children/${CHILD_ID}`);
    await page.getByRole("button", { name: "Archive profile" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(archiveCalled).toBe(false);
  });

  test("ac5_in_care_child_shows_the_blocked_notice_and_does_not_archive", async ({ page }) => {
    await stubList(page);
    await page.route(ARCHIVE, async (route) => {
      await route.fulfill({
        status: 200,
        json: { status: "child_in_care", childId: CHILD_ID, archivedAt: null },
      });
    });

    await page.goto(`/app/children/${CHILD_ID}`);
    await page.getByRole("button", { name: "Archive profile" }).click();
    await page.getByRole("button", { name: "Yes, archive" }).click();

    // Blocked notice (AC-5): release first. Minimal info — no care location leaked.
    await expect(page.getByText("currently in care", { exact: false })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/app/children/${CHILD_ID}$`));
  });

  test("edge2_already_archived_is_a_neutral_idempotent_result", async ({ page }) => {
    await stubList(page);
    await page.route(ARCHIVE, async (route) => {
      await route.fulfill({
        status: 200,
        json: { status: "already_archived", childId: CHILD_ID, archivedAt: "2026-01-01T00:00:00Z" },
      });
    });

    await page.goto(`/app/children/${CHILD_ID}`);
    await page.getByRole("button", { name: "Archive profile" }).click();
    await page.getByRole("button", { name: "Yes, archive" }).click();

    // The neutral idempotent message renders in a status (polite) region, NOT an
    // alert — that is what "neutral, not an error" means for EDGE-2.
    await expect(
      page.getByRole("status").filter({ hasText: "already archived" }),
    ).toBeVisible();
  });

  test("ac4_an_archived_child_shows_the_archived_indicator_and_no_edit_archive_actions", async ({
    page,
  }) => {
    // A child resolved with archivedAt set renders the Archived state indicator
    // (AC-4) and hides edit/archive (no self-serve restore, D-4).
    await stubList(page, child({ archivedAt: "2026-01-01T00:00:00Z" }));
    await page.goto(`/app/children/${CHILD_ID}`);

    await expect(page.getByText("Archived", { exact: false }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Archive profile" })).toHaveCount(0);
  });

  test("a11y_sensitive_section_is_labelled_restricted_and_owner_values_are_shown", async ({
    page,
  }) => {
    await stubList(page);
    await page.goto(`/app/children/${CHILD_ID}`);
    await expect(page.getByText("Sensitive health data")).toBeVisible();
    // The owner sees her own child's sensitive value, under the restricted label.
    await expect(page.getByText("peanuts")).toBeVisible();
    // No sensitive value leaks into the URL or page title.
    expect(page.url()).not.toMatch(/peanut|allerg|medical|photo/i);
    expect(await page.title()).not.toMatch(/peanut|allerg|medical/i);
  });
});
