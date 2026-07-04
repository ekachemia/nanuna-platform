import { expect, test, type Route } from "@playwright/test";

/**
 * Release to the registered mother (reception_admin/nanuna) — us_child_release:
 *   AC-1/AC-2/AC-4 valid mother token → released confirmation with check-out time + metering note
 *   AC-3/EDGE-1/EDGE-4 wrong/expired/reused token → NEUTRAL mismatch block, child stays in care, field cleared
 *   EDGE-2/EDGE-3 already-released / concurrent loser → neutral "already released", not an error
 *   EDGE-2 double-click releases only ONCE (the DB guarded UPDATE is the real guarantee)
 *   AC-3 the token field is mandatory — no "release anyway" path; empty submit is blocked client-side
 *   operator-only 403 → redirect to /403, never paints a result (threat-model UI gate)
 * behavior-over-snapshot; stubs the merged backend POST /v1/childcare/release via page.route.
 *
 * The controller ALWAYS answers 200 with a neutral result union — a refusal is a
 * business outcome, not an error, and never discloses the code, the mother, or which
 * check failed. Only childId + confirmToken travel on the wire; mother_id is
 * server-resolved (§3).
 */

const RELEASE = (u: URL) => u.pathname === "/v1/childcare/release";
const CHILD_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TOKEN = "482913";

async function fillEntry(page: import("@playwright/test").Page, child: string, token: string) {
  await page.getByLabel("Child ID").fill(child);
  // Default tab is Scan QR; its field label is "QR code".
  await page.getByLabel("QR code").fill(token);
}

test.describe("/console/childcare/release — release to the registered mother", () => {
  test("ac1_ac2_ac4_valid_token_lands_on_released_confirmation_with_time_and_metering", async ({ page }) => {
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        // §3 — only childId + confirmToken on the wire; mother_id is server-resolved.
        expect(JSON.parse(route.request().postData() ?? "{}")).toEqual({
          childId: CHILD_A,
          confirmToken: TOKEN,
        });
        return route.fulfill({
          status: 200,
          json: {
            result: {
              status: "released",
              custodyId: "cust-1",
              childId: CHILD_A,
              checkOutAt: "2026-07-02T15:00:00Z",
            },
          },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await expect(page.getByRole("heading", { name: "Release child", level: 1 })).toBeVisible();

    await fillEntry(page, CHILD_A, TOKEN);
    await page.getByRole("button", { name: "Release to mother" }).click();

    // Terminal success — released, check-out time + metering note shown (AC-1/AC-4).
    await expect(page.getByRole("heading", { name: "Released" })).toBeVisible();
    await expect(page.getByText("Childcare charge added to the visit.")).toBeVisible();
    // The mismatch block never appears on success.
    await expect(page.getByRole("heading", { name: "Can't release this child" })).toHaveCount(0);
  });

  test("ac3_edge1_edge4_refused_shows_neutral_mismatch_block_child_stays_in_care", async ({ page }) => {
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        // Wrong / expired / reused token — a single neutral refusal (200).
        return route.fulfill({ status: 200, json: { result: { status: "refused" } } });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await fillEntry(page, CHILD_A, "000000");
    await page.getByRole("button", { name: "Release to mother" }).click();

    // Neutral, non-disclosing refusal — no code, no mother name, no reason.
    await expect(page.getByRole("heading", { name: "Can't release this child" })).toBeVisible();
    await expect(
      page.getByText("This confirmation isn't valid for this child. Ask the registered mother to show her current pickup code."),
    ).toBeVisible();
    // The token field cleared so a stale value can't be reused; child context kept for retry.
    await expect(page.getByLabel("QR code")).toHaveValue("");
    // No released confirmation was painted — the child stays in care.
    await expect(page.getByRole("heading", { name: "Released" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("edge2_edge3_already_released_shows_neutral_state_not_an_error", async ({ page }) => {
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({
          status: 200,
          json: { result: { status: "already_released", childId: CHILD_A } },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await fillEntry(page, CHILD_A, TOKEN);
    await page.getByRole("button", { name: "Release to mother" }).click();

    await expect(page.getByRole("heading", { name: "Already released" })).toBeVisible();
    // Neutral — not the refusal block and not the transport error.
    await expect(page.getByRole("heading", { name: "Can't release this child" })).toHaveCount(0);
    await expect(page.getByText("Something went wrong. Please try again.")).toHaveCount(0);
  });

  test("pin_tab_is_an_equivalent_fallback_capture_method", async ({ page }) => {
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        expect(JSON.parse(route.request().postData() ?? "{}")).toEqual({
          childId: CHILD_A,
          confirmToken: TOKEN,
        });
        return route.fulfill({
          status: 200,
          json: { result: { status: "released", custodyId: "c", childId: CHILD_A, checkOutAt: "t" } },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await page.getByLabel("Child ID").fill(CHILD_A);
    // Switch to the PIN tab (the accessible/no-camera fallback, DL-2).
    await page.getByRole("tab", { name: "Enter PIN" }).click();
    await page.getByLabel("PIN").fill(TOKEN);
    await page.getByRole("button", { name: "Release to mother" }).click();

    await expect(page.getByRole("heading", { name: "Released" })).toBeVisible();
  });

  test("ac3_empty_token_is_blocked_client_side_no_release_request", async ({ page }) => {
    let posted = false;
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") posted = true;
      return route.fulfill({ status: 200, json: { result: { status: "refused" } } });
    });

    await page.goto("/console/childcare/release");
    await page.getByLabel("Child ID").fill(CHILD_A);
    // Leave the token empty — there is no "release anyway" path (AC-3 / DL-1).
    await page.getByRole("button", { name: "Release to mother" }).click();

    await expect(page.getByText("Enter the mother’s code.")).toBeVisible();
    expect(posted).toBe(false); // blocked at the client guard, no network call
  });

  test("edge2_double_click_releases_only_once", async ({ page }) => {
    let posts = 0;
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        posts += 1;
        await new Promise((r) => setTimeout(r, 150));
        return route.fulfill({
          status: 200,
          json: { result: { status: "released", custodyId: "c", childId: CHILD_A, checkOutAt: "t" } },
        });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await fillEntry(page, CHILD_A, TOKEN);
    // Locate structurally so the locator is stable across the label flip while in flight.
    const button = page.locator("form button[type=submit]");
    await button.click();
    await expect(button).toBeDisabled(); // single-submit guard (DB guarded UPDATE is authoritative)
    await button.click({ force: true }).catch(() => {});

    await expect(page.getByRole("heading", { name: "Released" })).toBeVisible();
    expect(posts).toBe(1);
  });

  test("operator_only_guard_non_operator_403_redirects_and_never_paints_result", async ({ page }) => {
    // A non-operator (e.g. a mother) who reaches this console and submits gets a
    // uniform authz 403. authzFetch redirects to /403 and the console stops — it must
    // NOT paint a release result or a transport-error notice (threat-model UI gate;
    // backend RolesGuard + RLS are authoritative).
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 403, json: { status: "forbidden" } });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await fillEntry(page, CHILD_A, TOKEN);
    await page.getByRole("button", { name: "Release to mother" }).click();

    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByRole("heading", { name: "Released" })).toHaveCount(0);
    await expect(page.getByText("Something went wrong. Please try again.")).toHaveCount(0);
  });

  test("transport_error_shows_neutral_retryable_notice", async ({ page }) => {
    await page.route(RELEASE, async (route: Route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 500, json: { message: "boom" } });
      }
      return route.fallback();
    });

    await page.goto("/console/childcare/release");
    await fillEntry(page, CHILD_A, TOKEN);
    await page.getByRole("button", { name: "Release to mother" }).click();

    await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
    // A transport fault is NOT the neutral mismatch block (which is a business refusal).
    await expect(page.getByRole("heading", { name: "Can't release this child" })).toHaveCount(0);
  });
});
