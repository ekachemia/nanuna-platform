"use client";

import { useCallback, useEffect, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../lib/i18n";
import { useT } from "../../../lib/i18n/locale-context";
import { apiBase, formatGel, getOwnVisit, type VisitDto, type VisitStatus } from "../../../lib/billing/visits";
import { MarkPaidButton } from "../../console/visits/[visitId]/mark-paid-button";

/**
 * My tab — a MOTHER reads HER OWN visit (us_open_visit + us_close_visit; app_map Mother app,
 * role: mother). Binds GET /v1/billing/visits/me; her tenant scope is her session
 * (RLS `mother_id = auth.uid()`), never a client id. Reads through authzFetch so a
 * session-expiry/denial is redirected and no tab data is painted.
 *
 * us_close_visit delta (D-6): a mother may SELF-SETTLE her OWN closed visit at the desk — when her
 * visit is `closed`, this tab offers the desk mark-paid action (the money is collected at the desk;
 * this records the settlement). Close itself stays operator-only (not offered here). On a real (or
 * idempotent no-op) mark-paid the tab reflects the Settled outcome (AC-2/AC-5). The ownership
 * re-check is server-side — the mother can only ever reach her own visit via /me.
 *
 * Required UI states, all reachable: loading, empty (no open visit — 404, a friendly message not an
 * error), error (with retry), and the populated tab (status pill + VAT-inclusive ₾ total, EDGE-4 →
 * ₾0.00 when the tab is fresh; closed → mark-paid; settled → outcome). All copy via i18n (ka+en);
 * tokens only; money via formatGel.
 */

const STATUS_LABEL: Record<VisitStatus, MessageKey> = {
  open: "visit.tab.status.open",
  closed: "visit.tab.status.closed",
  payment_pending: "visit.tab.status.payment_pending",
  settled: "visit.tab.status.settled",
};

const STATUS_PILL: Record<VisitStatus, string> = {
  open: "pill--open",
  closed: "pill--pending",
  payment_pending: "pill--pending",
  settled: "pill--settled",
};

type TabState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "none" }
  | { phase: "open"; visit: VisitDto };

export function MyTab() {
  const t = useT();
  const [state, setState] = useState<TabState>({ phase: "loading" });
  // Live status/total override once the mother self-settles her closed visit (AC-2/AC-5). The
  // contract has no GET-by-id; the tab reflects the transition returned by the mark-paid response.
  const [liveStatus, setLiveStatus] = useState<VisitStatus | null>(null);
  const [liveTotal, setLiveTotal] = useState<number | null>(null);

  // No router redirect needed on the mother surface beyond authzFetch's default; a denial is handled
  // by authzFetch throwing AuthzRedirect after navigating. We supply a no-op redirect via window.
  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => {
      window.location.assign(target);
    },
    currentPath: "/app/tab",
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await getOwnVisit({ apiBase: apiBase(), fetch, authz });
      if (out.status === "open") setState({ phase: "open", visit: out.visit });
      else if (out.status === "none") setState({ phase: "none" });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label={t("mytab.title")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("mytab.title")}</h1>
      </header>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("mytab.loading")}
        </p>
      )}

      {state.phase === "error" && (
        <div
          role="alert"
          style={{
            padding: "var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--pill-error-bg)",
            color: "var(--color-error)",
          }}
        >
          <p style={{ margin: "0 0 var(--space-12)", color: "var(--color-error)" }}>
            {t("mytab.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("mytab.retry")}
          </button>
        </div>
      )}

      {state.phase === "none" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("mytab.empty")}
        </p>
      )}

      {state.phase === "open" && (() => {
        const visit = state.visit;
        const status: VisitStatus = liveStatus ?? visit.status;
        const total = liveTotal ?? visit.totalGel;
        const isClosed = status === "closed";
        const isSettled = status === "settled";
        return (
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "var(--space-16)",
              }}
            >
              <h2 style={{ margin: 0 }}>{t("visit.tab.title")}</h2>
              <span className={`pill ${STATUS_PILL[status]}`}>{t(STATUS_LABEL[status])}</span>
            </div>
            <p style={{ margin: 0, color: "var(--color-muted)" }}>
              {t("visit.tab.openedAt")}:{" "}
              <time dateTime={visit.openedAt}>{visit.openedAt}</time>
            </p>
            {/* VAT-inclusive GEL total; ₾0.00 when the tab is fresh (§M+1 / EDGE-4). */}
            <p style={{ margin: "var(--space-8) 0 0", fontWeight: 600, color: "var(--color-ink)" }}>
              {t("visit.tab.total.label")}: {formatGel(total)}
            </p>

            {/* Settlement outcome — a returned state, not a failure (UX-D3); announced politely. */}
            {isSettled && (
              <p role="status" aria-live="polite" style={{ margin: "var(--space-8) 0 0", color: "var(--color-success)" }}>
                {t("settlement.settled.banner")} {formatGel(total)}
              </p>
            )}

            {/* Mother self-settle her OWN closed visit at the desk (D-6). Close stays operator-only. */}
            {isClosed && (
              <div style={{ margin: "var(--space-16) 0 0" }}>
                <MarkPaidButton
                  visitId={visit.id}
                  authz={authz}
                  onSettled={(settledVisit) => {
                    setLiveStatus(settledVisit.status);
                    setLiveTotal(settledVisit.totalGel);
                  }}
                />
              </div>
            )}
          </div>
        );
      })()}
    </section>
  );
}
