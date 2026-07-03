"use client";

import { useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  markVisitPaid,
  type MarkPaidOutcome,
  type VisitDto,
} from "../../../../lib/billing/close-visit";

/**
 * Desk mark-paid action (us_close_visit AC-2/AC-5, EDGE-6/7; ux "Settlement outcome"). Records the
 * MVP desk payment (closed → settled) — the mother pays at the desk and this marks the visit paid.
 * Shared between the reception console tab (operator marks any visit) and the mother's own tab
 * (mother marks HER OWN visit — D-6); the backend does the ownership re-check, a mother on another
 * mother's visit gets 403 → /403 via authzFetch.
 *
 * Only offered on a CLOSED visit (the §10 lifecycle order — a still-open visit can't be settled,
 * EDGE-7; the button is not rendered on an open tab). The button disables + spinner on click to
 * defend the visit-derived idempotency key against a double mark-paid (EDGE-2/6). On success the
 * parent updates the tab to the Settled outcome; a re-mark on an already-settled visit is a neutral
 * no-op (AC-5/EDGE-6).
 *
 * All copy via useT() (ka+en); tokens only. Reads route through authzFetch (redirect on 401/403).
 */

export function MarkPaidButton({
  visitId,
  authz,
  onSettled,
}: {
  visitId: string;
  authz: AuthzFetchDeps;
  /** Called with the settled visit + real/no-op flag so the tab shows the outcome (AC-2). */
  onSettled: (visit: VisitDto, settled: boolean) => void;
}) {
  const t = useT();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<null | "visit_not_closed" | "server">(null);

  async function doMarkPaid() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const out: MarkPaidOutcome = await markVisitPaid(
        { visitId },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "settled") {
        onSettled(out.visit, out.settled);
        return;
      }
      if (out.status === "visit_not_closed") setError("visit_not_closed");
      else setError("server");
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setError("server");
    }
    setSubmitting(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
      <button
        type="button"
        className="btn-primary"
        onClick={() => void doMarkPaid()}
        disabled={submitting}
        aria-busy={submitting}
      >
        {submitting ? t("markPaid.submitting") : t("markPaid.action")}
      </button>
      {error && (
        <p role="alert" style={{ margin: 0, color: "var(--color-error)" }}>
          {t(error === "visit_not_closed" ? "markPaid.error.visitNotClosed" : "markPaid.error.server")}
        </p>
      )}
    </div>
  );
}
