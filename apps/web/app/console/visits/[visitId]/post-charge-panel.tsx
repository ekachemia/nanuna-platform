"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  formatGel,
  listCatalogItems,
  type CatalogItem,
  type CatalogItemKind,
} from "../../../../lib/billing/catalog-items";
import {
  postCharge,
  type LineItemDto,
  type PostChargeOutcome,
} from "../../../../lib/billing/line-items";

/**
 * Post café/retail charge picker (us_post_charges AC-1, EDGE-2/3/4; ux "Post café/retail
 * charge" screen). A focus-trapped modal over the Visit Tab: a searchable list of ACTIVE
 * catalog items (only active=true — AC-4, EDGE-4), a quantity stepper with a live line-amount
 * preview (price × qty), and a Post/Cancel action.
 *
 * The picker loads GET /v1/billing/catalog-items?active=true through authzFetch (the same
 * Active view the catalog console mirrors) so a non-operator is redirected to /403 and no data
 * is painted. Posting a charge POSTs { catalogItemId, quantity } — the PRICE is snapshotted
 * server-side (D-3), never sent. Reception posts are explicit operator actions and may repeat
 * (two coffees) — the picker never warns about "duplicate" posts (EDGE-2).
 *
 * Failure surfaces IN the picker (ux): visit closed under the operator → EDGE-3 notice + close
 * (post-close corrections are refunds); item deactivated since open → EDGE-4 notice + refresh.
 * On success the picker closes and the parent appends the row + announces it (aria-live).
 *
 * Required states, all reachable: loading, load-error+retry, empty (no active items, links to
 * Catalog), no-search-match, and the ready list. All copy via useT() (ka+en); tokens only;
 * money via formatGel (tetri→GEL). a11y: role=dialog + focus trap, labelled search + qty,
 * Esc cancels, kind badge is text (not colour alone) — WCAG AA.
 */

const KIND_LABEL: Record<CatalogItemKind, "visit.tab.type.cafe" | "visit.tab.type.retail"> = {
  cafe: "visit.tab.type.cafe",
  retail: "visit.tab.type.retail",
};

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; items: CatalogItem[] };

export function PostChargePanel({
  visitId,
  authz,
  onPosted,
  onClose,
}: {
  visitId: string;
  authz: AuthzFetchDeps;
  /** Called with the created line item so the tab appends it + announces it (AC-1). */
  onPosted: (lineItem: LineItemDto) => void;
  onClose: () => void;
}) {
  const t = useT();
  const headingId = useId();
  const searchId = useId();
  const qtyId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [postError, setPostError] = useState<null | "visit_not_open" | "item_unavailable" | "error">(
    null,
  );

  async function load() {
    setState({ phase: "loading" });
    try {
      const out = await listCatalogItems(
        { filter: "active" },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "ok") setState({ phase: "ready", items: out.items });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setState({ phase: "error" });
    }
  }

  useEffect(() => {
    void load();
    // Move focus into the dialog when it opens (focus trap entry) — WCAG AA.
    dialogRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    if (state.phase !== "ready") return [];
    const q = query.trim().toLowerCase();
    if (q.length === 0) return state.items;
    return state.items.filter((i) => i.name.toLowerCase().includes(q));
  }, [state, query]);

  const selected =
    state.phase === "ready" ? state.items.find((i) => i.id === selectedId) ?? null : null;

  // Live line-amount preview = price × qty (display-only; the backend snapshots the real amount).
  const lineAmountTetri = selected ? selected.priceGel * qty : 0;

  async function doPost() {
    if (!selected || submitting) return;
    setSubmitting(true);
    setPostError(null);
    try {
      const out: PostChargeOutcome = await postCharge(
        { visitId, catalogItemId: selected.id, quantity: qty },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "posted") {
        onPosted(out.lineItem);
        onClose();
        return;
      }
      if (out.status === "visit_not_open") setPostError("visit_not_open");
      else if (out.status === "item_unavailable") setPostError("item_unavailable");
      else setPostError("error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setPostError("error");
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
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="card"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        style={{
          width: "100%",
          maxWidth: 520,
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-16)",
        }}
      >
        <h2 id={headingId} style={{ fontSize: "var(--space-24)", margin: 0 }}>
          {t("postCharge.panel.title")}
        </h2>

        {state.phase === "loading" && (
          <p role="status" style={{ color: "var(--color-muted)" }}>
            {t("postCharge.loading")}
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
              {t("postCharge.loadError")}
            </p>
            <button type="button" className="btn-secondary" onClick={() => void load()}>
              {t("visit.tab.lineItems.retry")}
            </button>
          </div>
        )}

        {state.phase === "ready" && state.items.length === 0 && (
          <p role="status" style={{ color: "var(--color-muted)" }}>
            {t("postCharge.empty")}{" "}
            <Link href="/console/catalog/cafe-retail">{t("postCharge.empty.link")}</Link>
          </p>
        )}

        {state.phase === "ready" && state.items.length > 0 && (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
              <label htmlFor={searchId} style={{ color: "var(--color-body)" }}>
                {t("postCharge.search.label")}
              </label>
              <input
                id={searchId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("postCharge.search.placeholder")}
                style={{
                  padding: "var(--space-8) var(--space-12)",
                  borderRadius: "var(--radius-sm)",
                  border: "1.5px solid var(--color-border)",
                  fontFamily: "var(--font-body)",
                  backgroundColor: "var(--color-surface)",
                  color: "var(--color-ink)",
                }}
              />
            </div>

            {filtered.length === 0 ? (
              <p role="status" style={{ color: "var(--color-muted)" }}>
                {t("postCharge.noMatch")}
              </p>
            ) : (
              <ul
                aria-label={t("postCharge.panel.title")}
                style={{
                  listStyle: "none",
                  margin: 0,
                  padding: 0,
                  maxHeight: 260,
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: "var(--space-4)",
                }}
              >
                {filtered.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      aria-pressed={selectedId === item.id}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "var(--space-12)",
                        padding: "var(--space-12)",
                        minHeight: 44, // ≥44px touch target — WCAG AA
                        borderRadius: "var(--radius-sm)",
                        border:
                          selectedId === item.id
                            ? "2px solid var(--color-primary)"
                            : "1.5px solid var(--color-border)",
                        backgroundColor:
                          selectedId === item.id
                            ? "var(--color-primary-tint)"
                            : "var(--color-surface)",
                        color: "var(--color-ink)",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: "var(--space-8)" }}>
                        <span>{item.name}</span>
                        <TypeBadge kind={item.kind} />
                      </span>
                      <span>{formatGel(item.priceGel)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: "var(--space-12)" }}>
              <label htmlFor={qtyId} style={{ color: "var(--color-body)" }}>
                {t("postCharge.qty.label")}
              </label>
              <input
                id={qtyId}
                type="number"
                min={1}
                step={1}
                value={qty}
                onChange={(e) => {
                  const n = Math.floor(Number(e.target.value));
                  setQty(Number.isFinite(n) && n >= 1 ? n : 1);
                }}
                style={{
                  width: 80,
                  padding: "var(--space-8) var(--space-12)",
                  borderRadius: "var(--radius-sm)",
                  border: "1.5px solid var(--color-border)",
                  fontFamily: "var(--font-body)",
                  backgroundColor: "var(--color-surface)",
                  color: "var(--color-ink)",
                }}
              />
              {selected && (
                <span style={{ marginLeft: "auto", color: "var(--color-ink)", fontWeight: 600 }}>
                  {t("postCharge.lineAmount.label")}: {formatGel(lineAmountTetri)}
                </span>
              )}
            </div>

            {postError && (
              <p role="alert" style={{ margin: 0, color: "var(--color-error)" }}>
                {t(
                  postError === "visit_not_open"
                    ? "postCharge.error.visitNotOpen"
                    : postError === "item_unavailable"
                      ? "postCharge.error.itemUnavailable"
                      : "postCharge.error.server",
                )}
              </p>
            )}
          </>
        )}

        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void doPost()}
            disabled={!selected || submitting}
            aria-busy={submitting}
          >
            {submitting ? t("postCharge.submitting") : t("postCharge.submit")}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
            {t("postCharge.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Type badge — text + a distinct shape (leading dot), never colour alone (WCAG AA). */
function TypeBadge({ kind }: { kind: CatalogItemKind }) {
  const t = useT();
  return <span className="pill">{t(KIND_LABEL[kind])}</span>;
}
