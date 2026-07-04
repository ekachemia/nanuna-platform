"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  formatGel,
  voidLineItem,
  type LineItemDto,
  type VoidChargeOutcome,
} from "../../../../lib/billing/line-items";

/**
 * Void line item (reason) dialog (us_void_line_item AC-1/AC-2/AC-3, EDGE-1/3/4; ux "Void line
 * item (reason)" screen). A focus-trapped modal over the Visit Tab: a read-only summary of the
 * target charge, a REQUIRED reason field, and a destructive-styled Void / Cancel action.
 *
 * The required-reason gate is enforced in the UI (Void stays disabled until a non-empty, TRIMMED
 * reason exists — AC-2/EDGE-3) AND server-side (the backend Zod `.trim().min(1)` re-validates and
 * is authoritative). The void POSTs only { reason } — the actor (voided_by) is the session (§3).
 *
 * Failure surfaces IN the dialog (ux): a visit that settled under the operator → EDGE-1
 * visit_settled notice (post-settlement corrections are refunds, us_refund); a transport fault →
 * server-error notice. On a real (or idempotent no-op) void the dialog closes and the parent marks
 * the row voided + decrements the running total + announces it (aria-live).
 *
 * a11y (WCAG AA): role=dialog + aria-modal, focus opens on the reason field, Esc cancels, the
 * disabled Void button carries an accessible name explaining why (aria-describedby → reason hint).
 * All copy via useT() (ka+en); tokens only; money via formatGel (tetri→GEL). Void is destructive-
 * styled but the helper copy clarifies the charge is KEPT and marked voided, not deleted (D-2).
 */
export function VoidLineItemPanel({
  item,
  authz,
  onVoided,
  onClose,
}: {
  /** The live line item being voided (read-only summary + the id to void). */
  item: LineItemDto;
  authz: AuthzFetchDeps;
  /** Called with the voided row so the tab marks it voided + decrements the total (AC-1). */
  onVoided: (lineItem: LineItemDto) => void;
  onClose: () => void;
}) {
  const t = useT();
  const headingId = useId();
  const reasonId = useId();
  const hintId = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [voidError, setVoidError] = useState<null | "visit_settled" | "error">(null);

  // A non-empty TRIMMED reason is the gate (AC-2/EDGE-3) — whitespace-only stays disabled.
  const reasonValid = reason.trim().length > 0;

  useEffect(() => {
    // Move focus into the dialog on the reason field (focus trap entry) — WCAG AA.
    reasonRef.current?.focus();
  }, []);

  async function doVoid() {
    if (!reasonValid || submitting) return;
    setSubmitting(true);
    setVoidError(null);
    try {
      const out: VoidChargeOutcome = await voidLineItem(
        { lineItemId: item.id, reason },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "voided") {
        onVoided(out.lineItem);
        onClose();
        return;
      }
      if (out.status === "visit_settled") setVoidError("visit_settled");
      else setVoidError("error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setVoidError("error");
    }
    setSubmitting(false);
  }

  return (
    <div
      // Overlay backdrop. Clicking it (not the dialog) cancels.
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "var(--space-48) var(--space-24)",
        backgroundColor: "var(--color-overlay)",
        zIndex: 50,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        className="card"
        style={{
          width: "100%",
          maxWidth: 480,
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-16)",
        }}
      >
        <h2 id={headingId} style={{ fontSize: "var(--space-24)", margin: 0 }}>
          {t("void.dialog.title")}
        </h2>

        {/* Read-only summary of the target charge — description + amount (₾). */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "var(--space-12)",
            padding: "var(--space-12)",
            borderRadius: "var(--radius-sm)",
            border: "1.5px solid var(--color-border)",
            backgroundColor: "var(--color-surface)",
          }}
        >
          <span style={{ color: "var(--color-ink)" }}>
            {item.quantity > 1 ? `${item.description} ×${item.quantity}` : item.description}
          </span>
          <span style={{ fontWeight: 600, color: "var(--color-ink)" }}>{formatGel(item.amountGel)}</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
          <label htmlFor={reasonId} style={{ color: "var(--color-body)" }}>
            {t("void.dialog.reason.label")}
          </label>
          <textarea
            id={reasonId}
            ref={reasonRef}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            aria-describedby={hintId}
            aria-required="true"
            style={{
              padding: "var(--space-8) var(--space-12)",
              borderRadius: "var(--radius-sm)",
              border: "1.5px solid var(--color-border)",
              fontFamily: "var(--font-body)",
              backgroundColor: "var(--color-surface)",
              color: "var(--color-ink)",
              resize: "vertical",
            }}
          />
          {/* Inline required-reason hint (also the disabled button's accessible reason). */}
          <p id={hintId} style={{ margin: 0, fontSize: "var(--space-12)", color: "var(--color-muted)" }}>
            {reasonValid ? t("void.dialog.helper") : t("void.dialog.reason.required")}
          </p>
        </div>

        {voidError && (
          <p role="alert" style={{ margin: 0, color: "var(--color-error)" }}>
            {t(voidError === "visit_settled" ? "void.error.visitSettled" : "void.error.server")}
          </p>
        )}

        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button
            type="button"
            className="btn-danger"
            onClick={() => void doVoid()}
            disabled={!reasonValid || submitting}
            aria-busy={submitting}
            aria-describedby={reasonValid ? undefined : hintId}
          >
            {submitting ? t("void.dialog.submitting") : t("void.dialog.confirm")}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
            {t("void.dialog.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
