"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  listProviders,
  listRooms,
  submitDeactivateProvider,
  submitDeactivateRoom,
  submitReactivateProvider,
  submitReactivateRoom,
  type ListStatus,
  type Provider,
  type ProviderCategory,
  type Room,
} from "../../../../lib/scheduling/resources";

/**
 * Providers & rooms console (reception_admin/admin) — us_providers_rooms. A two-tab
 * segmented control (Providers · Rooms, UX-D1) over one route (/console/catalog/resources),
 * each tab a list with an active/inactive filter (AC-4/AC-5 list semantics), row Edit +
 * soft-Deactivate (with confirmation, D-1) / Reactivate (AC-6). Loads through authzFetch
 * so a non-operator is redirected to /403 and resource data is NEVER painted (the backend
 * RolesGuard + RLS are the real enforcement).
 *
 * Required UI states, all reachable: loading, empty (per filter), error+retry, populated
 * table. All copy via i18n (ka+en); tokens only; a11y: role=tablist tabs (arrow-navigable),
 * a real <table>, a labelled filter select, a focus-trappable confirm dialog, role=alert/
 * status panels. Deactivate confirmation carries the EDGE-1 future-bookings warning as
 * static copy — the merged backend DELETE returns no bookings count (booking availability
 * is OOS-4), so no live {n} is available by contract.
 */

type Tab = "providers" | "rooms";

const CATEGORY_LABEL: Record<ProviderCategory, MessageKey> = {
  hair: "resources.category.hair",
  nail: "resources.category.nail",
  facial: "resources.category.facial",
  wellness: "resources.category.wellness",
};

export function ResourceConsole() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("providers");
  const providersTabId = useId();
  const roomsTabId = useId();
  const providersPanelId = useId();
  const roomsPanelId = useId();

  return (
    <section aria-label={t("resources.page.title")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("resources.page.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("resources.page.subtitle")}
        </p>
      </header>

      <div
        role="tablist"
        aria-label={t("resources.tablist.label")}
        style={{ display: "flex", gap: "var(--space-8)", marginBottom: "var(--space-24)" }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            setTab((cur) => (cur === "providers" ? "rooms" : "providers"));
          }
        }}
      >
        <TabButton
          id={providersTabId}
          panelId={providersPanelId}
          selected={tab === "providers"}
          onSelect={() => setTab("providers")}
          label="resources.tab.providers"
        />
        <TabButton
          id={roomsTabId}
          panelId={roomsPanelId}
          selected={tab === "rooms"}
          onSelect={() => setTab("rooms")}
          label="resources.tab.rooms"
        />
      </div>

      {tab === "providers" ? (
        <div role="tabpanel" id={providersPanelId} aria-labelledby={providersTabId}>
          <ProvidersPanel />
        </div>
      ) : (
        <div role="tabpanel" id={roomsPanelId} aria-labelledby={roomsTabId}>
          <RoomsPanel />
        </div>
      )}
    </section>
  );
}

function TabButton({
  id,
  panelId,
  selected,
  onSelect,
  label,
}: {
  id: string;
  panelId: string;
  selected: boolean;
  onSelect: () => void;
  label: MessageKey;
}) {
  const t = useT();
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls={panelId}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      className={selected ? "btn-primary" : "btn-secondary"}
    >
      {t(label)}
    </button>
  );
}

// --- Providers panel ---------------------------------------------------------

type ProvidersState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; providers: Provider[] };

function ProvidersPanel() {
  const t = useT();
  const router = useRouter();
  const [filter, setFilter] = useState<ListStatus>("active");
  const [state, setState] = useState<ProvidersState>({ phase: "loading" });
  const filterId = useId();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/catalog/resources",
  };

  const load = useCallback(async (status: ListStatus) => {
    setState({ phase: "loading" });
    try {
      const out = await listProviders({ status }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", providers: out.providers });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-16)",
          marginBottom: "var(--space-16)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-12)" }}>
          <label htmlFor={filterId} style={{ color: "var(--color-body)" }}>
            {t("resources.filter.label")}
          </label>
          <StatusFilter id={filterId} value={filter} onChange={setFilter} />
        </div>
        <Link href="/console/catalog/resources/providers/new" className="btn-primary">
          {t("resources.providers.create")}
        </Link>
      </div>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("resources.providers.loading")}
        </p>
      )}

      {state.phase === "error" && (
        <ErrorPanel
          message="resources.providers.error"
          retry="resources.providers.retry"
          onRetry={() => void load(filter)}
        />
      )}

      {state.phase === "ready" && state.providers.length === 0 && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t(emptyKey("providers", filter))}
        </p>
      )}

      {state.phase === "ready" && state.providers.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <Th k="resources.col.name" />
              <Th k="resources.col.category" />
              <Th k="resources.col.status" />
              <Th k="resources.col.actions" />
            </tr>
          </thead>
          <tbody>
            {state.providers.map((p) => (
              <ProviderRow
                key={p.id}
                provider={p}
                authz={authz}
                onChanged={() => void load(filter)}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ProviderRow({
  provider,
  authz,
  onChanged,
}: {
  provider: Provider;
  authz: AuthzFetchDeps;
  onChanged: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<null | "error" | "not_found">(null);

  async function doDeactivate() {
    setWorking(true);
    setError(null);
    try {
      const out = await submitDeactivateProvider(
        { id: provider.id },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "ok") {
        setConfirming(false);
        onChanged();
      } else setError(out.status === "not_found" ? "not_found" : "error");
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
      const out = await submitReactivateProvider(
        { id: provider.id },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "ok") onChanged();
      else setError(out.status === "not_found" ? "not_found" : "error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("error");
    }
    setWorking(false);
  }

  return (
    <tr>
      <Td>{provider.name}</Td>
      <Td>{t(CATEGORY_LABEL[provider.category])}</Td>
      <Td>
        <StatusBadge active={provider.active} />
      </Td>
      <Td>
        <RowActions
          active={provider.active}
          name={provider.name}
          working={working}
          error={error}
          editHref={`/console/catalog/resources/providers/${encodeURIComponent(provider.id)}/edit`}
          onDeactivateClick={() => setConfirming(true)}
          onReactivateClick={() => void doReactivate()}
        />
        {confirming && (
          <DeactivateConfirm
            kind="provider"
            resourceName={provider.name}
            working={working}
            onConfirm={() => void doDeactivate()}
            onCancel={() => {
              setConfirming(false);
              setError(null);
            }}
          />
        )}
      </Td>
    </tr>
  );
}

// --- Rooms panel -------------------------------------------------------------

type RoomsState = { phase: "loading" } | { phase: "error" } | { phase: "ready"; rooms: Room[] };

function RoomsPanel() {
  const t = useT();
  const router = useRouter();
  const [filter, setFilter] = useState<ListStatus>("active");
  const [state, setState] = useState<RoomsState>({ phase: "loading" });
  const filterId = useId();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/catalog/resources",
  };

  const load = useCallback(async (status: ListStatus) => {
    setState({ phase: "loading" });
    try {
      const out = await listRooms({ status }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", rooms: out.rooms });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-16)",
          marginBottom: "var(--space-16)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-12)" }}>
          <label htmlFor={filterId} style={{ color: "var(--color-body)" }}>
            {t("resources.filter.label")}
          </label>
          <StatusFilter id={filterId} value={filter} onChange={setFilter} />
        </div>
        <Link href="/console/catalog/resources/rooms/new" className="btn-primary">
          {t("resources.rooms.create")}
        </Link>
      </div>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("resources.rooms.loading")}
        </p>
      )}

      {state.phase === "error" && (
        <ErrorPanel
          message="resources.rooms.error"
          retry="resources.rooms.retry"
          onRetry={() => void load(filter)}
        />
      )}

      {state.phase === "ready" && state.rooms.length === 0 && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t(emptyKey("rooms", filter))}
        </p>
      )}

      {state.phase === "ready" && state.rooms.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <Th k="resources.col.name" />
              <Th k="resources.col.status" />
              <Th k="resources.col.actions" />
            </tr>
          </thead>
          <tbody>
            {state.rooms.map((r) => (
              <RoomRow key={r.id} room={r} authz={authz} onChanged={() => void load(filter)} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function RoomRow({
  room,
  authz,
  onChanged,
}: {
  room: Room;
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
      const out = await submitDeactivateRoom({ id: room.id }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") {
        setConfirming(false);
        onChanged();
      } else setError(out.status === "not_found" ? "not_found" : "error");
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
      const out = await submitReactivateRoom({ id: room.id }, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") onChanged();
      else setError(out.status === "not_found" ? "not_found" : "error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("error");
    }
    setWorking(false);
  }

  return (
    <tr>
      <Td>{room.name}</Td>
      <Td>
        <StatusBadge active={room.active} />
      </Td>
      <Td>
        <RowActions
          active={room.active}
          name={room.name}
          working={working}
          error={error}
          editHref={`/console/catalog/resources/rooms/${encodeURIComponent(room.id)}/edit`}
          onDeactivateClick={() => setConfirming(true)}
          onReactivateClick={() => void doReactivate()}
        />
        {confirming && (
          <DeactivateConfirm
            kind="room"
            resourceName={room.name}
            working={working}
            onConfirm={() => void doDeactivate()}
            onCancel={() => {
              setConfirming(false);
              setError(null);
            }}
          />
        )}
      </Td>
    </tr>
  );
}

// --- Shared presentational pieces --------------------------------------------

function emptyKey(kind: "providers" | "rooms", filter: ListStatus): MessageKey {
  if (filter === "inactive")
    return kind === "providers" ? "resources.providers.emptyInactive" : "resources.rooms.emptyInactive";
  if (filter === "active")
    return kind === "providers" ? "resources.providers.emptyActive" : "resources.rooms.emptyActive";
  return kind === "providers" ? "resources.providers.empty" : "resources.rooms.empty";
}

function StatusFilter({
  id,
  value,
  onChange,
}: {
  id: string;
  value: ListStatus;
  onChange: (v: ListStatus) => void;
}) {
  const t = useT();
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as ListStatus)}
      style={{
        padding: "var(--space-8) var(--space-12)",
        borderRadius: "var(--radius-sm)",
        border: "1.5px solid var(--color-border)",
        fontFamily: "var(--font-body)",
        backgroundColor: "var(--color-surface)",
        color: "var(--color-ink)",
      }}
    >
      <option value="active">{t("resources.filter.active")}</option>
      <option value="inactive">{t("resources.filter.inactive")}</option>
      <option value="all">{t("resources.filter.all")}</option>
    </select>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  const t = useT();
  return (
    <span className={active ? "pill pill--settled" : "pill"}>
      {t(active ? "resources.status.active" : "resources.status.inactive")}
    </span>
  );
}

function RowActions({
  active,
  name,
  working,
  error,
  editHref,
  onDeactivateClick,
  onReactivateClick,
}: {
  active: boolean;
  name: string;
  working: boolean;
  error: null | "error" | "not_found";
  editHref: string;
  onDeactivateClick: () => void;
  onReactivateClick: () => void;
}) {
  const t = useT();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
      <div style={{ display: "flex", gap: "var(--space-8)", alignItems: "center" }}>
        <Link href={editHref} className="btn-secondary">
          {t("resources.row.edit")}
        </Link>
        {active ? (
          <button
            type="button"
            className="btn-secondary"
            onClick={onDeactivateClick}
            aria-label={`${t("resources.row.deactivate")}: ${name}`}
          >
            {t("resources.row.deactivate")}
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary"
            onClick={onReactivateClick}
            disabled={working}
            aria-busy={working}
            aria-label={`${t("resources.row.reactivate")}: ${name}`}
          >
            {t("resources.row.reactivate")}
          </button>
        )}
      </div>
      {error && (
        <span role="alert" style={{ color: "var(--color-error)" }}>
          {t(error === "not_found" ? "resources.row.notFound" : "resources.row.actionError")}
        </span>
      )}
    </div>
  );
}

function ErrorPanel({
  message,
  retry,
  onRetry,
}: {
  message: MessageKey;
  retry: MessageKey;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <div
      role="alert"
      style={{
        padding: "var(--space-16)",
        borderRadius: "var(--radius-md)",
        backgroundColor: "var(--pill-error-bg)",
        color: "var(--color-error)",
      }}
    >
      <p style={{ margin: "0 0 var(--space-12)", color: "var(--color-error)" }}>{t(message)}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>
        {t(retry)}
      </button>
    </div>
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

/**
 * Soft-deactivate confirmation (D-1) — warns it is not a hard delete, and that any
 * future bookings on the resource stay booked and are not cancelled (EDGE-1). The
 * merged backend returns no live bookings count (booking availability is OOS-4), so
 * the warning is static copy rather than a computed {n}.
 */
function DeactivateConfirm({
  kind,
  resourceName,
  working,
  onConfirm,
  onCancel,
}: {
  kind: "provider" | "room";
  resourceName: string;
  working: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const headingId = useId();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      className="card"
      style={{ padding: "var(--space-16)", maxWidth: 400, marginTop: "var(--space-8)" }}
    >
      <h2 id={headingId} style={{ fontSize: "var(--space-24)", margin: "0 0 var(--space-8)" }}>
        {t(kind === "provider"
            ? "resources.deactivate.provider.heading"
            : "resources.deactivate.room.heading",
        )}
      </h2>
      <p style={{ color: "var(--color-body)", margin: "0 0 var(--space-12)" }}>
        {t("resources.deactivate.body")}
      </p>
      <p style={{ color: "var(--color-body)", margin: "0 0 var(--space-16)" }}>
        {t("resources.deactivate.bookingsWarning")}
      </p>
      <p style={{ color: "var(--color-muted)", margin: "0 0 var(--space-16)" }}>{resourceName}</p>
      <div style={{ display: "flex", gap: "var(--space-12)" }}>
        {/* Destructive dialog defaults focus to Cancel (UX Interaction Details). */}
        <button
          type="button"
          className="btn-secondary"
          onClick={onCancel}
          disabled={working}
          autoFocus
        >
          {t("resources.deactivate.cancel")}
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={onConfirm}
          disabled={working}
          aria-busy={working}
        >
          {working
            ? t("resources.deactivate.working")
            : t("resources.deactivate.action")}
        </button>
      </div>
    </div>
  );
}
