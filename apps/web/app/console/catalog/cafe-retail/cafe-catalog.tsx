"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { t, type MessageKey } from "../../../../lib/i18n";
import {
  apiBase,
  formatGel,
  listCatalogItems,
  submitDeactivateCatalogItem,
  submitReactivateCatalogItem,
  type CatalogItem,
  type CatalogItemKind,
  type ListFilter,
} from "../../../../lib/billing/catalog-items";

/**
 * Café/retail catalog list (reception_admin/admin) — us_cafe_retail_catalog AC-3
 * (list + deactivate), AC-4 (filter — the Active view mirrors what us_post_charges
 * offers), EDGE-2 (reactivate). Loads GET /v1/billing/catalog-items through authzFetch
 * so a non-operator is redirected to /403 and catalog data is NEVER painted (the
 * backend RolesGuard + RLS are the real enforcement). Each row carries Edit + a soft
 * Deactivate (with confirmation, D-2 — preserves history) / Reactivate control.
 *
 * Required UI states, all reachable: loading, empty (per filter), error (with retry),
 * and the populated table. All copy via i18n (ka+en); tokens only; money shown as ₾ via
 * formatGel (tetri→GEL, no float drift); a11y: a real <table> with header cells, a
 * labelled filter select, a modal confirm dialog, role=status/alert panels.
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; items: CatalogItem[] };

const KIND_LABEL: Record<CatalogItemKind, MessageKey> = {
  cafe: "cafeCatalog.kind.cafe",
  retail: "cafeCatalog.kind.retail",
};

export function CafeCatalog() {
  const router = useRouter();
  const [filter, setFilter] = useState<ListFilter>("active");
  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const filterId = useId();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/catalog/cafe-retail",
  };

  const load = useCallback(async (f: ListFilter) => {
    setState({ phase: "loading" });
    try {
      const out = await listCatalogItems({ filter: f }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", items: out.items });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop rendering
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  return (
    <section aria-label={t("en", "cafeCatalog.list.title")}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-16)",
          marginBottom: "var(--space-24)",
        }}
      >
        <div>
          <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>
            {t("en", "cafeCatalog.list.title")}
          </h1>
          <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t("en", "cafeCatalog.list.subtitle")}
          </p>
        </div>
        <Link href="/console/catalog/cafe-retail/new" className="btn-primary">
          {t("en", "cafeCatalog.list.create")}
        </Link>
      </header>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--space-12)",
          marginBottom: "var(--space-16)",
        }}
      >
        <label htmlFor={filterId} style={{ color: "var(--color-body)" }}>
          {t("en", "cafeCatalog.filter.label")}
        </label>
        <select
          id={filterId}
          value={filter}
          onChange={(e) => setFilter(e.target.value as ListFilter)}
          style={{
            padding: "var(--space-8) var(--space-12)",
            borderRadius: "var(--radius-sm)",
            border: "1.5px solid var(--color-border)",
            fontFamily: "var(--font-body)",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-ink)",
          }}
        >
          <option value="active">{t("en", "cafeCatalog.filter.active")}</option>
          <option value="inactive">{t("en", "cafeCatalog.filter.inactive")}</option>
          <option value="all">{t("en", "cafeCatalog.filter.all")}</option>
        </select>
      </div>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("en", "cafeCatalog.list.loading")}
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
            {t("en", "cafeCatalog.list.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load(filter)}>
            {t("en", "cafeCatalog.list.retry")}
          </button>
        </div>
      )}

      {state.phase === "ready" && state.items.length === 0 && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t(
            "en",
            filter === "inactive" ? "cafeCatalog.list.emptyInactive" : "cafeCatalog.list.empty",
          )}
        </p>
      )}

      {state.phase === "ready" && state.items.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <Th k="cafeCatalog.col.name" />
              <Th k="cafeCatalog.col.kind" />
              <Th k="cafeCatalog.col.price" />
              <Th k="cafeCatalog.col.status" />
              <Th k="cafeCatalog.col.actions" />
            </tr>
          </thead>
          <tbody>
            {state.items.map((item) => (
              <CafeRow key={item.id} item={item} authz={authz} onChanged={() => void load(filter)} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Th({ k }: { k: MessageKey }) {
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
      {t("en", k)}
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

/** One catalog row: Edit link + Deactivate (with confirm) / Reactivate (AC-3/EDGE-2). */
function CafeRow({
  item,
  authz,
  onChanged,
}: {
  item: CatalogItem;
  authz: AuthzFetchDeps;
  onChanged: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<null | "error" | "not_found">(null);

  async function doDeactivate() {
    setWorking(true);
    setError(null);
    try {
      const out = await submitDeactivateCatalogItem(
        { id: item.id },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "ok") {
        setConfirming(false);
        onChanged();
      } else if (out.status === "not_found") setError("not_found");
      else setError("error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("error");
    }
    setWorking(false);
  }

  async function doReactivate() {
    setWorking(true);
    setError(null);
    try {
      const out = await submitReactivateCatalogItem(
        { id: item.id },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "ok") onChanged();
      else if (out.status === "not_found") setError("not_found");
      else setError("error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("error");
    }
    setWorking(false);
  }

  return (
    <tr>
      <Td>{item.name}</Td>
      <Td>
        <span className="pill">{t("en", KIND_LABEL[item.kind])}</span>
      </Td>
      <Td>{formatGel(item.priceGel)}</Td>
      <Td>
        <span className={item.active ? "pill pill--settled" : "pill"}>
          {t("en", item.active ? "cafeCatalog.status.active" : "cafeCatalog.status.inactive")}
        </span>
      </Td>
      <Td>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
          <div style={{ display: "flex", gap: "var(--space-8)", alignItems: "center" }}>
            <Link
              href={`/console/catalog/cafe-retail/${encodeURIComponent(item.id)}/edit`}
              className="btn-secondary"
            >
              {t("en", "cafeCatalog.row.edit")}
            </Link>
            {item.active ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConfirming(true)}
                aria-label={`${t("en", "cafeCatalog.row.deactivate")}: ${item.name}`}
              >
                {t("en", "cafeCatalog.row.deactivate")}
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void doReactivate()}
                disabled={working}
                aria-busy={working}
                aria-label={`${t("en", "cafeCatalog.row.reactivate")}: ${item.name}`}
              >
                {t("en", "cafeCatalog.row.reactivate")}
              </button>
            )}
          </div>

          {error && (
            <span role="alert" style={{ color: "var(--color-error)" }}>
              {t("en", error === "not_found" ? "cafeCatalog.row.notFound" : "cafeCatalog.row.actionError")}
            </span>
          )}

          {confirming && (
            <DeactivateConfirm
              itemName={item.name}
              working={working}
              onConfirm={() => void doDeactivate()}
              onCancel={() => {
                setConfirming(false);
                setError(null);
              }}
            />
          )}
        </div>
      </Td>
    </tr>
  );
}

/** Soft-deactivate confirmation — warns it is not a hard delete (D-2, EDGE-1). */
function DeactivateConfirm({
  itemName,
  working,
  onConfirm,
  onCancel,
}: {
  itemName: string;
  working: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const headingId = useId();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      className="card"
      style={{ padding: "var(--space-16)", maxWidth: 360 }}
    >
      <h2 id={headingId} style={{ fontSize: "var(--space-24)", margin: "0 0 var(--space-8)" }}>
        {t("en", "cafeCatalog.deactivate.confirm.heading")}
      </h2>
      <p style={{ color: "var(--color-body)", margin: "0 0 var(--space-16)" }}>
        {t("en", "cafeCatalog.deactivate.confirm.body")}
      </p>
      <p style={{ color: "var(--color-muted)", margin: "0 0 var(--space-16)" }}>{itemName}</p>
      <div style={{ display: "flex", gap: "var(--space-12)" }}>
        <button
          type="button"
          className="btn-primary"
          onClick={onConfirm}
          disabled={working}
          aria-busy={working}
        >
          {working
            ? t("en", "cafeCatalog.deactivate.confirm.working")
            : t("en", "cafeCatalog.deactivate.confirm.action")}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={working}>
          {t("en", "cafeCatalog.deactivate.confirm.cancel")}
        </button>
      </div>
    </div>
  );
}
