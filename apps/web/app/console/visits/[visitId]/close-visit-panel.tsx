"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  closeVisit,
  formatGel,
  type ChildInCare,
  type CloseVisitOutcome,
  type VisitDto,
} from "../../../../lib/billing/close-visit";

/**
 * Close visit confirmation + the §10 children-still-in-care blocker (us_close_visit AC-1/AC-3/AC-4,
 * EDGE-1/5; ux "Close visit confirmation" + "Children-still-in-care blocker"). A focus-trapped modal
 * over the Visit Tab.
 *
 * Two mutually-exclusive states live in this one dialog (ux):
 *   1. CONFIRM — restate the finalized VAT-inclusive total and warn close can't be undone. The
 *      "Close & settle" button disables + spinner on click to defend the visit-derived idempotency
 *      key against a double-close (EDGE-2). Focus opens on the SAFE default (Cancel) so a stray Enter
 *      never settles (ux Interaction / WCAG AA); Esc cancels.
 *   2. BLOCKER — if close returns 409 children_in_care, this dialog swaps to a HARD blocker naming the
 *      children still in care (AC-3) with a link to the release flow. There is NO "close anyway"
 *      (D-2/UX-D2); the only forward path is releasing the children. The visit stays open.
 *
 * On a successful close (closed:true — AC-1, or an idempotent no-op closed:false — AC-5/EDGE-5) the
 * parent updates the tab to the closed/settled outcome. All copy via useT() (ka+en); tokens only;
 * money via formatGel (tetri→GEL). Reads route through authzFetch so a non-operator (403) is
 * redirected to /403 and no tab is painted (AC-5).
 */

type PanelState =
  | { phase: "confirm" }
  | { phase: "submitting" }
  | { phase: "blocked"; children: ChildInCare[] }
  | { phase: "error" };

export function CloseVisitPanel({
  visitId,
  totalGel,
  authz,
  onClosed,
  onCancel,
}: {
  visitId: string;
  /** The finalized VAT-inclusive total (tetri) to restate in the confirmation. */
  totalGel: number;
  authz: AuthzFetchDeps;
  /** Called with the closed visit + real/no-op flag so the tab shows the settlement outcome (AC-1). */
  onClosed: (visit: VisitDto, closed: boolean) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<PanelState>({ phase: "confirm" });

  useEffect(() => {
    // Focus the SAFE default (Cancel) on open so an accidental Enter doesn't settle (WCAG AA).
    cancelRef.current?.focus();
  }, []);

  async function doClose() {
    setState({ phase: "submitting" });
    try {
      const out: CloseVisitOutcome = await closeVisit(
        { visitId },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "closed") {
        onClosed(out.visit, out.closed);
        return;
      }
      if (out.status === "children_in_care") {
        setState({ phase: "blocked", children: out.children });
        return;
      }
      setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setState({ phase: "error" });
    }
  }

  const submitting = state.phase === "submitting";

  return (
    <div
      onMouseDown={(e) => {
        // Backdrop click cancels — but NOT while a close is in flight or the blocker is shown
        // (the blocker's forward path is explicit — Back to tab / Go to release).
        if (e.target === e.currentTarget && !submitting && state.phase !== "blocked") onCancel();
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
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="card"
        onKeyDown={(e) => {
          // Esc cancels the confirmation; on the blocker it returns to the tab (never "close anyway").
          if (e.key === "Escape" && !submitting) onCancel();
        }}
        style={{
          width: "100%",
          maxWidth: 520,
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-16)",
        }}
      >
        {state.phase === "blocked" ? (
          <BlockerBody
            headingId={headingId}
            children={state.children}
            onBack={onCancel}
          />
        ) : (
          <>
            <h2 id={headingId} style={{ fontSize: "var(--space-24)", margin: 0 }}>
              {t("closeVisit.confirm.title")}
            </h2>

            {/* Restate the finalized VAT-inclusive total for confirmation (AC-1/AC-4 zero-total). */}
            <p style={{ margin: 0, fontWeight: 600, color: "var(--color-ink)" }}>
              {t("closeVisit.confirm.total")}: {formatGel(totalGel)}
            </p>

            <p style={{ margin: 0, color: "var(--color-body)" }}>{t("closeVisit.confirm.body")}</p>

            {state.phase === "error" && (
              <p role="alert" style={{ margin: 0, color: "var(--color-error)" }}>
                {t("closeVisit.error.server")}
              </p>
            )}

            <div style={{ display: "flex", gap: "var(--space-12)" }}>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void doClose()}
                disabled={submitting}
                aria-busy={submitting}
              >
                {submitting ? t("closeVisit.confirm.submitting") : t("closeVisit.confirm.submit")}
              </button>
              <button
                ref={cancelRef}
                type="button"
                className="btn-secondary"
                onClick={onCancel}
                disabled={submitting}
              >
                {t("closeVisit.confirm.cancel")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The §10 hard blocker (AC-3). Lists the children still in care by NAME (with their assigned Nanuna
 * if returned) and routes to the release flow. No "close anyway" — the visit stays open (D-2/UX-D2).
 */
function BlockerBody({
  headingId,
  children,
  onBack,
}: {
  headingId: string;
  children: ChildInCare[];
  onBack: () => void;
}) {
  const t = useT();
  return (
    <>
      <h2 id={headingId} style={{ fontSize: "var(--space-24)", margin: 0, color: "var(--color-error)" }}>
        {t("closeVisit.blocker.title")}
      </h2>
      <p style={{ margin: 0, color: "var(--color-body)" }}>{t("closeVisit.blocker.body")}</p>

      <ul
        aria-label={t("closeVisit.blocker.title")}
        style={{ margin: 0, paddingLeft: "var(--space-24)", color: "var(--color-ink)" }}
      >
        {children.map((c) => (
          <li key={c.childId} style={{ marginBottom: "var(--space-4)" }}>
            {c.name}
            {c.nanunaId ? (
              <span style={{ color: "var(--color-muted)" }}>
                {" "}
                — {t("closeVisit.blocker.nanuna")}: <code>{c.nanunaId}</code>
              </span>
            ) : null}
          </li>
        ))}
      </ul>

      <div style={{ display: "flex", gap: "var(--space-12)" }}>
        <Link href="/console/childcare/release" className="btn-primary">
          {t("closeVisit.blocker.goToRelease")}
        </Link>
        <button type="button" className="btn-secondary" onClick={onBack}>
          {t("closeVisit.blocker.back")}
        </button>
      </div>
    </>
  );
}
