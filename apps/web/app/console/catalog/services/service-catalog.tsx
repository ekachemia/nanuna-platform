"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { t, type MessageKey } from "../../../../lib/i18n";
import {
  apiBase,
  formatGel,
  listServices,
  submitDeactivateService,
  submitReactivateService,
  type ListStatus,
  type Service,
  type ServiceCategory,
} from "../../../../lib/scheduling/services";

/**
 * Service catalog list (reception_admin/admin) — us_service_catalog AC-3 (list +
 * deactivate), AC-4 (filter excludes inactive from the bookable/active view), AC-5
 * (reactivate). Loads GET /v1/scheduling/services through authzFetch so a
 * non-operator is redirected to /403 and catalog data is NEVER painted (the backend
 * RolesGuard + RLS are the real enforcement). Each row carries Edit + a soft
 * Deactivate (with confirmation, D-1) / Reactivate control.
 *
 * Required UI states, all reachable: loading skeleton, empty state (per filter),
 * error (with retry), and the populated table. All copy via i18n (ka+en); tokens
 * only; money shown as ₾ via formatGel (tetri→GEL); a11y: a real <table> with header
 * cells, a labelled filter select, a modal confirm dialog, role=status/alert panels.
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; services: Service[] };

const CATEGORY_LABEL: Record<ServiceCategory, MessageKey> = {
  hair: "catalog.category.hair",
  nail: "catalog.category.nail",
  facial: "catalog.category.facial",
  wellness: "catalog.category.wellness",
};

export function ServiceCatalog() {
  const router = useRouter();
  const [filter, setFilter] = useState<ListStatus>("active");
  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const filterId = useId();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/catalog/services",
  };

  const load = useCallback(async (status: ListStatus) => {
    setState({ phase: "loading" });
    try {
      const out = await listServices({ status }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", services: out.services });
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
    <section aria-label={t("en", "catalog.list.title")}>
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
          <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("en", "catalog.list.title")}</h1>
          <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t("en", "catalog.list.subtitle")}
          </p>
        </div>
        <Link href="/console/catalog/services/new" className="btn-primary">
          {t("en", "catalog.list.create")}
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
          {t("en", "catalog.filter.label")}
        </label>
        <select
          id={filterId}
          value={filter}
          onChange={(e) => setFilter(e.target.value as ListStatus)}
          style={{
            padding: "var(--space-8) var(--space-12)",
            borderRadius: "var(--radius-sm)",
            border: "1.5px solid var(--color-border)",
            fontFamily: "var(--font-body)",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-ink)",
          }}
        >
          <option value="active">{t("en", "catalog.filter.active")}</option>
          <option value="inactive">{t("en", "catalog.filter.inactive")}</option>
          <option value="all">{t("en", "catalog.filter.all")}</option>
        </select>
      </div>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("en", "catalog.list.loading")}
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
            {t("en", "catalog.list.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load(filter)}>
            {t("en", "catalog.list.retry")}
          </button>
        </div>
      )}

      {state.phase === "ready" && state.services.length === 0 && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("en", filter === "inactive" ? "catalog.list.emptyInactive" : "catalog.list.empty")}
        </p>
      )}

      {state.phase === "ready" && state.services.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <Th k="catalog.col.name" />
              <Th k="catalog.col.category" />
              <Th k="catalog.col.duration" />
              <Th k="catalog.col.price" />
              <Th k="catalog.col.status" />
              <Th k="catalog.col.actions" />
            </tr>
          </thead>
          <tbody>
            {state.services.map((s) => (
              <ServiceRow key={s.id} service={s} authz={authz} onChanged={() => void load(filter)} />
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

/** One catalog row: Edit link + Deactivate (with confirm) / Reactivate (AC-3/AC-5). */
function ServiceRow({
  service,
  authz,
  onChanged,
}: {
  service: Service;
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
      const out = await submitDeactivateService({ id: service.id }, { apiBase: apiBase(), fetch, authz });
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
      const out = await submitReactivateService({ id: service.id }, { apiBase: apiBase(), fetch, authz });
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
      <Td>{service.name}</Td>
      <Td>{t("en", CATEGORY_LABEL[service.category])}</Td>
      <Td>
        {service.defaultDurationMin} {t("en", "catalog.duration.minutes")}
      </Td>
      <Td>{formatGel(service.priceGel)}</Td>
      <Td>
        <span className={service.active ? "pill pill--settled" : "pill"}>
          {t("en", service.active ? "catalog.status.active" : "catalog.status.inactive")}
        </span>
      </Td>
      <Td>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
          <div style={{ display: "flex", gap: "var(--space-8)", alignItems: "center" }}>
            <Link
              href={`/console/catalog/services/${encodeURIComponent(service.id)}/edit`}
              className="btn-secondary"
            >
              {t("en", "catalog.row.edit")}
            </Link>
            {service.active ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConfirming(true)}
                aria-label={`${t("en", "catalog.row.deactivate")}: ${service.name}`}
              >
                {t("en", "catalog.row.deactivate")}
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void doReactivate()}
                disabled={working}
                aria-busy={working}
                aria-label={`${t("en", "catalog.row.reactivate")}: ${service.name}`}
              >
                {t("en", "catalog.row.reactivate")}
              </button>
            )}
          </div>

          {error && (
            <span role="alert" style={{ color: "var(--color-error)" }}>
              {t("en", error === "not_found" ? "catalog.row.notFound" : "catalog.row.actionError")}
            </span>
          )}

          {confirming && (
            <DeactivateConfirm
              serviceName={service.name}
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

/** Soft-deactivate confirmation — warns it is not a hard delete (D-1). */
function DeactivateConfirm({
  serviceName,
  working,
  onConfirm,
  onCancel,
}: {
  serviceName: string;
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
        {t("en", "catalog.deactivate.confirm.heading")}
      </h2>
      <p style={{ color: "var(--color-body)", margin: "0 0 var(--space-16)" }}>
        {t("en", "catalog.deactivate.confirm.body")}
      </p>
      <p style={{ color: "var(--color-muted)", margin: "0 0 var(--space-16)" }}>{serviceName}</p>
      <div style={{ display: "flex", gap: "var(--space-12)" }}>
        <button
          type="button"
          className="btn-primary"
          onClick={onConfirm}
          disabled={working}
          aria-busy={working}
        >
          {working
            ? t("en", "catalog.deactivate.confirm.working")
            : t("en", "catalog.deactivate.confirm.action")}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={working}>
          {t("en", "catalog.deactivate.confirm.cancel")}
        </button>
      </div>
    </div>
  );
}
