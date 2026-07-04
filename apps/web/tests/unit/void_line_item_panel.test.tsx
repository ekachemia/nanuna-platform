// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../lib/i18n/locale-context";
import { VoidLineItemPanel } from "../../app/console/visits/[visitId]/void-line-item-panel";
import type { LineItemDto } from "../../lib/billing/line-items";

// LocaleProvider calls useRouter().refresh() on setLocale; mock next/navigation so the provider
// mounts without a Next runtime (mirrors locale_context.test.tsx).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

/**
 * Component test for the Void line item (reason) dialog (us_void_line_item, ux "Void line item
 * (reason)"). Complements the e2e (which drives the real tab): here we render the dialog in
 * isolation to lock down, deterministically:
 *   - i18n RUNTIME pattern: under LocaleProvider initialLocale="ka" every string resolves to the
 *     Georgian catalog via useT() (no hardcoded literals). ka+en parity is separately enforced by
 *     the i18n unit guard; this proves the active locale actually reaches this story's surface.
 *   - AC-2 / EDGE-3 reason-required gate: the Void confirm stays disabled for an empty and a
 *     whitespace-only reason and enables only on a non-empty trimmed reason.
 *   - a11y (WCAG AA): role=dialog + aria-modal, the reason field is aria-required, and the disabled
 *     confirm is associated with the required-reason hint via aria-describedby.
 *
 * The void network call is stubbed via an injected authz.fetch; the panel calls voidLineItem which
 * reads deps.fetch, so no real network is touched.
 */

const LIVE_ITEM: LineItemDto = {
  id: "li-1",
  visitId: "v-1",
  type: "cafe",
  sourceRef: "c1",
  description: "Latte",
  quantity: 1,
  amountGel: 850, // ₾8.50
  voidedAt: null,
  voidedBy: null,
  voidReason: null,
  createdAt: "2026-07-02T10:05:00Z",
};

function makeAuthz(fetchImpl: typeof globalThis.fetch) {
  return { fetch: fetchImpl, redirect: vi.fn(), currentPath: "/console/visits/v-1" };
}

function renderPanel(
  locale: "ka" | "en",
  overrides: {
    fetch?: typeof globalThis.fetch;
    onVoided?: (li: LineItemDto) => void;
    onClose?: () => void;
  } = {},
) {
  const fetchImpl =
    overrides.fetch ??
    (vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ lineItem: { ...LIVE_ITEM, voidedAt: "x", voidReason: "r" }, voided: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof globalThis.fetch);
  const onVoided = overrides.onVoided ?? vi.fn();
  const onClose = overrides.onClose ?? vi.fn();
  render(
    <LocaleProvider initialLocale={locale}>
      <VoidLineItemPanel item={LIVE_ITEM} authz={makeAuthz(fetchImpl)} onVoided={onVoided} onClose={onClose} />
    </LocaleProvider>,
  );
  return { fetchImpl, onVoided, onClose };
}

afterEach(() => {
  cleanup();
  document.cookie = "nanuna_locale=; path=/; max-age=0";
});

describe("VoidLineItemPanel", () => {
  it("i18n_renders_georgian_copy_from_the_catalog_at_runtime", () => {
    renderPanel("ka");
    // Dialog title, reason label, confirm + cancel — all Georgian catalog strings via useT().
    expect(screen.getByRole("heading", { name: "გავაუქმოთ ეს დარიცხვა?" })).toBeTruthy();
    expect(screen.getByLabelText("მიზეზი (სავალდებულო)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "დარიცხვის გაუქმება" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "გაუქმება" })).toBeTruthy();
  });

  it("i18n_renders_english_copy_when_locale_is_en", () => {
    renderPanel("en");
    expect(screen.getByRole("heading", { name: "Void this charge?" })).toBeTruthy();
    expect(screen.getByLabelText("Reason (required)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Void charge" })).toBeTruthy();
  });

  it("ac2_edge3_confirm_disabled_until_a_non_empty_trimmed_reason", () => {
    renderPanel("en");
    const confirm = screen.getByRole("button", { name: "Void charge" }) as HTMLButtonElement;
    const reason = screen.getByLabelText("Reason (required)") as HTMLTextAreaElement;
    // Empty → disabled (AC-2).
    expect(confirm.disabled).toBe(true);
    // Whitespace-only → still disabled (EDGE-3: trimmed to empty).
    fireEvent.change(reason, { target: { value: "   " } });
    expect(confirm.disabled).toBe(true);
    // A real reason enables it.
    fireEvent.change(reason, { target: { value: "mistake" } });
    expect(confirm.disabled).toBe(false);
  });

  it("a11y_dialog_is_modal_reason_is_required_and_disabled_confirm_is_described", () => {
    renderPanel("en");
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    const reason = screen.getByLabelText("Reason (required)");
    expect(reason.getAttribute("aria-required")).toBe("true");
    // While disabled the confirm is described by the required-reason hint (accessible name explains why).
    const confirm = screen.getByRole("button", { name: "Void charge" });
    const describedBy = confirm.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const hint = document.getElementById(describedBy!);
    expect(hint?.textContent).toBe("A reason is required to void a charge.");
  });

  it("ac1_submitting_a_real_void_calls_onVoided_and_closes", async () => {
    const onVoided = vi.fn();
    const onClose = vi.fn();
    renderPanel("en", { onVoided, onClose });
    fireEvent.change(screen.getByLabelText("Reason (required)"), { target: { value: "wrong item" } });
    fireEvent.click(screen.getByRole("button", { name: "Void charge" }));
    await waitFor(() => expect(onVoided).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("edge1_visit_settled_409_surfaces_the_refund_notice_and_keeps_the_dialog_open", async () => {
    const settledFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "visit_settled" }), {
        status: 409,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof globalThis.fetch;
    const onVoided = vi.fn();
    const onClose = vi.fn();
    renderPanel("en", { fetch: settledFetch, onVoided, onClose });
    fireEvent.change(screen.getByLabelText("Reason (required)"), { target: { value: "too late" } });
    fireEvent.click(screen.getByRole("button", { name: "Void charge" }));
    // The refund message appears IN the dialog (alert); no void applied, dialog stays open.
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("This visit is settled — corrections are now refunds."),
    );
    expect(onVoided).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
