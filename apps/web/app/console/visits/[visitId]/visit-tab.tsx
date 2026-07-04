"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import { formatGel, type VisitDto, type VisitStatus } from "../../../../lib/billing/visits";
import {
  apiBase,
  listLineItems,
  type LineItemDto,
  type LineItemType,
} from "../../../../lib/billing/line-items";
import { PostChargePanel } from "./post-charge-panel";
import { CloseVisitPanel } from "./close-visit-panel";
import { MarkPaidButton } from "./mark-paid-button";
import { VoidLineItemPanel } from "./void-line-item-panel";

/**
 * Visit Tab (canonical) — CLOSE + SETTLEMENT delta (us_close_visit; ux UX-D1/UX-D2/UX-D3).
 *
 * This delta adds the TERMINAL close flow to the shared surface (ux UX-D1): the "Close visit"
 * primary action on an open tab, the close confirmation restating the finalized VAT-inclusive total,
 * the §10 children-still-in-care blocker (hard, no override — UX-D2), the desk mark-paid action on a
 * closed visit, and the settlement outcome (Settled / to-settle). Status pill now covers `closed`.
 * Close is operator-only; mark-paid may be run by an operator here (mother self-settle is on /app/tab).
 * The outcome is surfaced as a returned state, not a close failure (UX-D3). See us_post_charges below.
 *
 * ── POST-CHARGE delta (us_post_charges; ux UX-D1/UX-D2) ──
 *
 * us_open_visit owns the freshly-opened (empty) tab and the landing transition; THIS story
 * owns the POPULATED line-items table + the "Post café/retail charge" action on the shared
 * surface. All four LINE_ITEMS.type values accrue to the one open visit (§1): café/retail rows
 * are reception-posted here; service (booking.done) / childcare (custody.released) rows arrive
 * via the backend event seam and simply appear in the GET list with NO operator UI (D-2).
 *
 * The visit HEADER (status/total) still comes from the sessionStorage handoff written by the
 * Today / Arrivals open flow — this story's merged contract exposes GET .../line-items but NO
 * GET-visit-by-id, so we do NOT invent one; a cold deep-link keeps the neutral "open from Today"
 * prompt (unchanged from us_open_visit). The line-items TABLE loads from the new
 * GET /v1/billing/visits/:id/line-items through authzFetch (a non-operator → /403, no data
 * painted). After a successful post the new row is appended, the running total ticks up by the
 * snapshotted line amount, and the change is announced via aria-live (AC-1; ux Interaction).
 *
 * Required states, all reachable: landed-open (header + line-items loading → populated/empty),
 * line-items load error + retry, the post picker (loading/empty/error/success), and the cold
 * prompt. All copy via useT() (ka+en); tokens only; money via formatGel (tetri→GEL). Type badge
 * is text (not colour alone) and the status pill conveys state with text — WCAG AA.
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
  closed: "visit.tab.status.closed",
  payment_pending: "visit.tab.status.payment_pending",
  settled: "visit.tab.status.settled",
};

/** Status pill variant — text conveys state; colour reinforces it (WCAG AA). */
const STATUS_PILL: Record<VisitStatus, string> = {
  open: "pill--open",
  closed: "pill--pending",
  payment_pending: "pill--pending",
  settled: "pill--settled",
};

const TYPE_LABEL: Record<LineItemType, MessageKey> = {
  service: "visit.tab.type.service",
  childcare: "visit.tab.type.childcare",
  cafe: "visit.tab.type.cafe",
  retail: "visit.tab.type.retail",
};

type TabState =
  | { phase: "landed"; visit: VisitDto; reused: boolean }
  | { phase: "cold" };

type LineItemsState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; items: LineItemDto[] };

export function VisitTab({ visitId }: { visitId: string }) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<TabState>({ phase: "cold" });
  const [reuseDismissed, setReuseDismissed] = useState(false);
  const [lines, setLines] = useState<LineItemsState>({ phase: "loading" });
  const [totalGel, setTotalGel] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  // The live line item the operator is voiding (opens the reason dialog) — us_void_line_item.
  const [voidTarget, setVoidTarget] = useState<LineItemDto | null>(null);
  // Live status override once close / mark-paid transitions the visit (the contract has no GET-by-id,
  // so the tab reflects the transition returned by the close/mark-paid responses — AC-1/AC-2/UX-D3).
  const [liveStatus, setLiveStatus] = useState<VisitStatus | null>(null);
  const [announce, setAnnounce] = useState("");

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/console/visits/${visitId}`,
  };

  const loadLines = useCallback(async () => {
    setLines({ phase: "loading" });
    try {
      const out = await listLineItems({ visitId }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setLines({ phase: "ready", items: out.items });
      else setLines({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setLines({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitId]);

  useEffect(() => {
    // Read the handoff the Today flow wrote (client-only; no GET-by-id in the contract).
    try {
      const raw = sessionStorage.getItem(handoffKey(visitId));
      if (raw) {
        const parsed = JSON.parse(raw) as VisitHandoff;
        if (parsed.visit && parsed.visit.id === visitId) {
          setState({ phase: "landed", visit: parsed.visit, reused: Boolean(parsed.reused) });
          setTotalGel(parsed.visit.totalGel);
        }
      }
    } catch {
      // A malformed/absent handoff is the cold-landing case, not an error.
    }
  }, [visitId]);

  // Once landed on an open tab, load its line items (the populated table).
  useEffect(() => {
    if (state.phase === "landed") void loadLines();
  }, [state.phase, loadLines]);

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
  const status: VisitStatus = liveStatus ?? visit.status;
  const isOpen = status === "open";
  const isClosed = status === "closed";
  const isSettled = status === "settled";
  const displayTotal = totalGel ?? visit.totalGel;

  /** AC-1: a posted charge appends its row, ticks the total, and is announced (aria-live). */
  function onPosted(lineItem: LineItemDto) {
    setLines((prev) =>
      prev.phase === "ready" ? { phase: "ready", items: [...prev.items, lineItem] } : prev,
    );
    setTotalGel((prev) => (prev ?? 0) + lineItem.amountGel);
    setAnnounce(`${t("postCharge.posted.announce")} ${lineItem.description} ${formatGel(lineItem.amountGel)}`);
  }

  /**
   * us_void_line_item AC-1: a voided row is replaced in place with its voided form (struck,
   * badge, reason — kept, not deleted, D-2); the running total drops by the voided amount and the
   * change is announced (aria-live). An idempotent no-op (voided:false) still lands here with the
   * already-voided row; the row was live in our list so we still swap + decrement once (the amount
   * matches the original charge).
   */
  function onVoided(voidedItem: LineItemDto) {
    setLines((prev) =>
      prev.phase === "ready"
        ? { phase: "ready", items: prev.items.map((li) => (li.id === voidedItem.id ? voidedItem : li)) }
        : prev,
    );
    setTotalGel((prev) => (prev ?? 0) - voidedItem.amountGel);
    setAnnounce(
      `${t("void.announce")} ${formatGel(Math.max(0, (totalGel ?? 0) - voidedItem.amountGel))}`,
    );
  }

  /** AC-1: a real (or idempotent no-op) close finalizes the tab; reflect the closed status + total. */
  function onClosed(closedVisit: VisitDto, _closed: boolean) {
    setCloseOpen(false);
    setLiveStatus(closedVisit.status);
    setTotalGel(closedVisit.totalGel);
  }

  /** AC-2: a real (or idempotent no-op) mark-paid settles the visit; reflect the settled status. */
  function onSettled(settledVisit: VisitDto, _settled: boolean) {
    setLiveStatus(settledVisit.status);
    setTotalGel(settledVisit.totalGel);
  }

  return (
    <section aria-label={t("visit.tab.title")}>
      {/* Polite live region so screen-reader users hear an added charge without a focus jump. */}
      <div aria-live="polite" role="status" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {announce}
      </div>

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

      <VisitHeader visit={visit} status={status} totalGel={displayTotal} />

      {/* Settlement outcome banner — a returned state, not a close failure (UX-D3). aria-live so
          screen-reader users hear the result reveal. */}
      {(isClosed || isSettled) && (
        <div
          role="status"
          aria-live="polite"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--space-8)",
            padding: "var(--space-12) var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: isSettled ? "var(--pill-settled-bg)" : "var(--pill-pending-bg)",
            color: isSettled ? "var(--color-success)" : "var(--color-warning)",
            margin: "var(--space-24) 0 0",
          }}
        >
          <span aria-hidden="true">{isSettled ? "✓" : "•"}</span>
          <span>
            {isSettled
              ? `${t("settlement.settled.banner")} ${formatGel(displayTotal)}`
              : `${t("settlement.closed.banner")}: ${formatGel(displayTotal)}`}
          </span>
        </div>
      )}

      {/* Post-settlement: no void is offered on any row; a refund hint links to the refund path
          (us_void_line_item AC-3 / ux UX-D3). */}
      {isSettled && (
        <p
          role="note"
          style={{ margin: "var(--space-16) 0 0", color: "var(--color-muted)" }}
        >
          {t("void.settled.hint")}
        </p>
      )}

      {isOpen && (
        <div style={{ display: "flex", gap: "var(--space-12)", margin: "var(--space-24) 0 0" }}>
          <button type="button" className="btn-primary" onClick={() => setPickerOpen(true)}>
            {t("postCharge.action")}
          </button>
          {/* Close visit — the terminal action (operator-only, §10 gate enforced server-side). */}
          <button type="button" className="btn-secondary" onClick={() => setCloseOpen(true)}>
            {t("closeVisit.action")}
          </button>
        </div>
      )}

      {/* Desk mark-paid — only on a CLOSED visit (§10 lifecycle order; a settled visit is done). */}
      {isClosed && (
        <div style={{ margin: "var(--space-16) 0 0" }}>
          <MarkPaidButton visitId={visitId} authz={authz} onSettled={onSettled} />
        </div>
      )}

      {lines.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)", marginTop: "var(--space-16)" }}>
          {t("visit.tab.lineItems.loading")}
        </p>
      )}

      {lines.phase === "error" && (
        <div
          role="alert"
          style={{
            marginTop: "var(--space-16)",
            padding: "var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--pill-error-bg)",
            color: "var(--color-error)",
          }}
        >
          <p style={{ margin: "0 0 var(--space-12)", color: "var(--color-error)" }}>
            {t("visit.tab.lineItems.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void loadLines()}>
            {t("visit.tab.lineItems.retry")}
          </button>
        </div>
      )}

      {lines.phase === "ready" && (
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "var(--space-24)" }}>
          <thead>
            <tr>
              <Th k="visit.tab.col.item" />
              <Th k="visit.tab.col.type" />
              <Th k="visit.tab.col.amount" />
              {/* Actions column — the per-row Void action (open visits only). */}
              {isOpen && <Th k="visit.tab.col.actions" />}
            </tr>
          </thead>
          <tbody>
            {lines.items.length === 0 ? (
              <tr>
                <td
                  colSpan={isOpen ? 4 : 3}
                  style={{ padding: "var(--space-24) var(--space-12)", color: "var(--color-muted)" }}
                >
                  {t("visit.tab.empty")}
                </td>
              </tr>
            ) : (
              lines.items.map((li) => (
                <LineItemRow
                  key={li.id}
                  item={li}
                  showActions={isOpen}
                  onVoid={() => setVoidTarget(li)}
                />
              ))
            )}
          </tbody>
        </table>
      )}

      {pickerOpen && (
        <PostChargePanel
          visitId={visitId}
          authz={authz}
          onPosted={onPosted}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {closeOpen && (
        <CloseVisitPanel
          visitId={visitId}
          totalGel={displayTotal}
          authz={authz}
          onClosed={onClosed}
          onCancel={() => setCloseOpen(false)}
        />
      )}

      {voidTarget && (
        <VoidLineItemPanel
          item={voidTarget}
          authz={authz}
          onVoided={onVoided}
          onClose={() => setVoidTarget(null)}
        />
      )}
    </section>
  );
}

function VisitHeader({
  visit,
  status,
  totalGel,
}: {
  visit: VisitDto;
  status: VisitStatus;
  totalGel: number;
}) {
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
        <span className={`pill ${STATUS_PILL[status]}`}>{t(STATUS_LABEL[status])}</span>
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

      {/* Running total — VAT-inclusive, GEL; ticks up as charges accrue (§M+1). */}
      <p style={{ margin: "var(--space-8) 0 0", fontWeight: 600, color: "var(--color-ink)" }}>
        {t("visit.tab.total.label")}: {formatGel(totalGel)}
      </p>
    </header>
  );
}

/**
 * One line-item row — item/description, type badge (text, not colour alone), amount (₾).
 *
 * us_void_line_item: a voided row (voidedAt set) renders struck-through + dimmed with a Voided
 * badge and its reason (kept, not deleted — D-2), and carries NO Void action (idempotent — AC-5).
 * A live row on an OPEN visit carries the per-row Void action (AC-1). Voided state is conveyed by
 * the badge TEXT + strike + reason, never colour alone (WCAG AA).
 */
function LineItemRow({
  item,
  showActions,
  onVoid,
}: {
  item: LineItemDto;
  showActions: boolean;
  onVoid: () => void;
}) {
  const t = useT();
  const isVoided = item.voidedAt !== null;
  const label = item.quantity > 1 ? `${item.description} ×${item.quantity}` : item.description;
  const struck: React.CSSProperties = isVoided
    ? { textDecoration: "line-through", color: "var(--color-muted)" }
    : {};
  return (
    <tr style={isVoided ? { opacity: 0.7 } : undefined}>
      <Td>
        <span style={struck}>{label}</span>
        {isVoided && (
          <>
            {" "}
            <span className="pill pill--error">{t("void.badge")}</span>
            {item.voidReason && (
              <div style={{ marginTop: "var(--space-4)", color: "var(--color-muted)", fontSize: "13px" }}>
                {t("void.reason.prefix")} {item.voidReason}
              </div>
            )}
          </>
        )}
      </Td>
      <Td>
        <span className="pill">{t(TYPE_LABEL[item.type])}</span>
      </Td>
      <Td>
        <span style={struck}>{formatGel(item.amountGel)}</span>
      </Td>
      {showActions && (
        <Td>
          {!isVoided && (
            <button
              type="button"
              className="btn-secondary"
              onClick={onVoid}
              // Accessible name names the charge being voided (aria-live not needed on a button).
              aria-label={`${t("void.row.action")}: ${item.description}`}
            >
              {t("void.row.action")}
            </button>
          )}
        </Td>
      )}
    </tr>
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

function Td({ children }: { children: React.ReactNode }) {
  return (
    <td
      style={{
        padding: "var(--space-12)",
        borderBottom: "1px solid var(--color-border)",
        verticalAlign: "top",
      }}
    >
      {children}
    </td>
  );
}
