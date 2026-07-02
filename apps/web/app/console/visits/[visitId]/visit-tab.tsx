"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import { formatGel, type VisitDto, type VisitStatus } from "../../../../lib/billing/visits";

/**
 * Visit Tab (canonical) — OPEN-state delta only (us_open_visit; ux UX-D1).
 *
 * This story owns the freshly-opened (empty) tab and the landing transition onto it — NOT posting,
 * voiding, or closing (sibling stories own those and the GET-by-id read). The operator reaches this
 * tab from the Today / Arrivals "Open visit" action, which hands off the just-opened VisitDto (and
 * whether it was newly opened or reused) via sessionStorage keyed by the visit id — the contract
 * for this story exposes POST /v1/billing/visits (open/reuse) but no GET-visit-by-id, so we do NOT
 * invent an endpoint. A cold deep-link (no handoff) shows a neutral prompt to open from Today, never
 * an error.
 *
 * Required UI states, all reachable: landed-open (populated header + empty line-items table with the
 * ₾0.00 total, EDGE-4), the reuse banner (AC-2/D-3 — neutral, dismissible, text+icon not colour), and
 * the cold-landing prompt. All copy via i18n (ka+en); tokens only; money via formatGel (tetri→GEL).
 * The status pill conveys state with text (not colour alone); focus moves to the header on landing so
 * screen-reader users land in the new context (ux Interaction Details / WCAG AA).
 */

/** Session handoff shape written by Today / Arrivals on a successful open. */
export interface VisitHandoff {
  visit: VisitDto;
  reused: boolean; // true when an existing open visit was reused (AC-2 already-open notice)
}

/** sessionStorage key for the just-opened visit handoff (per visit id). */
export function handoffKey(visitId: string): string {
  return `nanuna.visit.open.${visitId}`;
}

const STATUS_LABEL: Record<VisitStatus, MessageKey> = {
  open: "visit.tab.status.open",
  payment_pending: "visit.tab.status.payment_pending",
  settled: "visit.tab.status.settled",
};

type TabState =
  | { phase: "landed"; visit: VisitDto; reused: boolean }
  | { phase: "cold" };

export function VisitTab({ visitId }: { visitId: string }) {
  const t = useT();
  const [state, setState] = useState<TabState>({ phase: "cold" });
  const [reuseDismissed, setReuseDismissed] = useState(false);

  useEffect(() => {
    // Read the handoff the Today flow wrote (client-only; no GET-by-id in this story's contract).
    try {
      const raw = sessionStorage.getItem(handoffKey(visitId));
      if (raw) {
        const parsed = JSON.parse(raw) as VisitHandoff;
        if (parsed.visit && parsed.visit.id === visitId) {
          setState({ phase: "landed", visit: parsed.visit, reused: Boolean(parsed.reused) });
        }
      }
    } catch {
      // A malformed/absent handoff is the cold-landing case, not an error.
    }
  }, [visitId]);

  if (state.phase === "cold") {
    return (
      <section aria-label={t("visit.tab.title")}>
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("visit.tab.loading")}
        </p>
        <Link href="/console/today" className="btn-secondary" style={{ marginTop: "var(--space-16)" }}>
          {t("today.title")}
        </Link>
      </section>
    );
  }

  const { visit, reused } = state;

  return (
    <section aria-label={t("visit.tab.title")}>
      {reused && !reuseDismissed && (
        <div
          role="status"
          aria-live="polite"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--space-8)",
            padding: "var(--space-12) var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--color-primary-tint)",
            color: "var(--color-primary-hover)",
            margin: "0 0 var(--space-24)",
          }}
        >
          <span aria-hidden="true">ℹ️</span>
          <span style={{ flex: 1 }}>{t("visit.tab.reused.banner")}</span>
          <button type="button" className="btn-secondary" onClick={() => setReuseDismissed(true)}>
            {t("visit.tab.reused.dismiss")}
          </button>
        </div>
      )}

      <VisitHeader visit={visit} />

      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "var(--space-24)" }}>
        <thead>
          <tr>
            <Th k="visit.tab.col.item" />
            <Th k="visit.tab.col.type" />
            <Th k="visit.tab.col.amount" />
          </tr>
        </thead>
        <tbody>
          <tr>
            <td
              colSpan={3}
              style={{ padding: "var(--space-24) var(--space-12)", color: "var(--color-muted)" }}
            >
              {t("visit.tab.empty")}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function VisitHeader({ visit }: { visit: VisitDto }) {
  const t = useT();
  return (
    <header
      // Focus target so screen-reader users land in the new context after open (ux WCAG AA).
      tabIndex={-1}
      className="card"
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "var(--space-16)",
        }}
      >
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("visit.tab.title")}</h1>
        {/* Status conveyed by text (not colour alone) — WCAG AA. */}
        <span className="pill pill--open">{t(STATUS_LABEL[visit.status])}</span>
      </div>

      <p style={{ margin: 0, color: "var(--color-body)" }}>
        {t("visit.tab.mother")}: <code>{visit.motherId}</code>
      </p>
      <p style={{ margin: 0, color: "var(--color-muted)" }}>
        {t("visit.tab.openedAt")}:{" "}
        <time dateTime={visit.openedAt}>{visit.openedAt}</time>
      </p>
      <p style={{ margin: 0, color: "var(--color-muted)" }}>
        {t("visit.tab.openedBy")}: <code>{visit.openedBy}</code>
      </p>

      {/* Running total — VAT-inclusive, GEL; 0 at open (EDGE-4). No separate VAT line (§M+1). */}
      <p style={{ margin: "var(--space-8) 0 0", fontWeight: 600, color: "var(--color-ink)" }}>
        {t("visit.tab.total.label")}: {formatGel(visit.totalGel)}
      </p>
    </header>
  );
}

function Th({ k }: { k: MessageKey }) {
  const t = useT();
  return (
    <th
      scope="col"
      style={{
        textAlign: "left",
        padding: "var(--space-8) var(--space-12)",
        borderBottom: "1px solid var(--color-border)",
        color: "var(--color-body)",
      }}
    >
      {t(k)}
    </th>
  );
}
