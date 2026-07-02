"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../lib/i18n";
import { useT } from "../../../lib/i18n/locale-context";
import {
  apiBase,
  listStaff,
  OPERATOR_ROLES,
  submitChangeRole,
  type AppRole,
  type OperatorRole,
  type StaffUser,
} from "../../../lib/identity/staff";

/**
 * Staff list (admin) — us_staff_accounts AC-3 (admin view) + AC-4 (role change).
 * Loads GET /v1/identity/staff through authzFetch so a non-admin is redirected to
 * /403 and staff data is NEVER painted (AC-3 UI gate; the backend AdminGuard + RLS
 * are the real enforcement). Each row carries a role-change control (AC-4 /
 * EDGE-4: last_admin_protected surfaced).
 *
 * Required UI states, all reachable: loading skeleton, empty state, error (with
 * retry), and the populated list. All copy via i18n (ka+en); tokens only; a11y:
 * a real <table> with header cells, labelled selects, role=status/alert panels.
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; staff: StaffUser[] };

export function StaffList() {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/staff",
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await listStaff({ apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", staff: out.staff });
      else setState({ phase: "error" });
    } catch (e) {
      // authzFetch already redirected (401/403) — stop rendering, don't show an error.
      if (e instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label={t("staff.list.title")}>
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
          <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("staff.list.title")}</h1>
          <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t("staff.list.subtitle")}
          </p>
        </div>
        <Link href="/console/staff/new" className="btn-primary">
          {t("staff.list.create")}
        </Link>
      </header>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("staff.list.loading")}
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
            {t("staff.list.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("staff.list.retry")}
          </button>
        </div>
      )}

      {state.phase === "ready" && state.staff.length === 0 && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("staff.list.empty")}
        </p>
      )}

      {state.phase === "ready" && state.staff.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <Th k="staff.list.col.email" />
              <Th k="staff.list.col.role" />
              <Th k="staff.list.col.status" />
              <Th k="staff.list.col.actions" />
            </tr>
          </thead>
          <tbody>
            {state.staff.map((s) => (
              <StaffRow key={s.id} user={s} authz={authz} />
            ))}
          </tbody>
        </table>
      )}
    </section>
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

const ROLE_LABEL: Record<AppRole, MessageKey> = {
  mother: "staff.role.nanuna", // never displayed for staff rows; kept total for the type
  reception_admin: "staff.role.reception_admin",
  nanuna: "staff.role.nanuna",
  admin: "staff.role.admin",
};

const STATUS_LABEL: Record<StaffUser["status"], MessageKey> = {
  invite_pending: "staff.status.invite_pending",
  active: "staff.status.active",
};

/** One staff row with an inline role-change control (AC-4). */
function StaffRow({ user, authz }: { user: StaffUser; authz: AuthzFetchDeps }) {
  const t = useT();
  const selectId = useId();
  const [role, setRole] = useState<StaffUser["role"]>(user.role);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<
    null | "success" | "last_admin_protected" | "not_found" | "error"
  >(null);

  // An `admin` row is not demotable via this flow (EDGE-2/EDGE-4) — show it read-only.
  const editable = OPERATOR_ROLES.includes(user.role as OperatorRole);

  async function onSave() {
    if (role === user.role) return;
    setSaving(true);
    setResult(null);
    try {
      const out = await submitChangeRole(
        { id: user.id, role: role as OperatorRole },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "role_changed") setResult("success");
      else if (out.status === "last_admin_protected") setResult("last_admin_protected");
      else if (out.status === "not_found") setResult("not_found");
      else setResult("error");
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop
      setResult("error");
    }
    setSaving(false);
  }

  const resultKey: MessageKey | null =
    result === "success"
      ? "staff.role.change.success"
      : result === "last_admin_protected"
        ? "staff.role.change.lastAdmin"
        : result === "not_found"
          ? "staff.role.change.notFound"
          : result === "error"
            ? "staff.role.change.error"
            : null;

  return (
    <tr>
      <Td>{user.email}</Td>
      <Td>{t(ROLE_LABEL[user.role])}</Td>
      <Td>{t(STATUS_LABEL[user.status])}</Td>
      <Td>
        {editable ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
            <div style={{ display: "flex", gap: "var(--space-8)", alignItems: "center" }}>
              {/* aria-label (not a visible label) carries the accessible name so the
                  email is not duplicated as on-screen text in the Actions cell. */}
              <RoleSelect
                id={selectId}
                ariaLabel={`${t("staff.role.change.label")}: ${user.email}`}
                value={role as OperatorRole}
                onChange={(v) => setRole(v)}
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void onSave()}
                disabled={saving || role === user.role}
                aria-busy={saving}
              >
                {saving ? t("staff.role.change.saving") : t("staff.role.change.save")}
              </button>
            </div>
            {resultKey && (
              <span
                role={result === "success" ? "status" : "alert"}
                style={{
                  color: result === "success" ? "var(--color-success)" : "var(--color-error)",
                }}
              >
                {t(resultKey)}
              </span>
            )}
          </div>
        ) : (
          <span style={{ color: "var(--color-muted)" }}>—</span>
        )}
      </Td>
    </tr>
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

/** A role <select> offering ONLY operator roles (reception_admin / nanuna) — EDGE-2. */
export function RoleSelect(props: {
  id: string;
  ariaLabel: string;
  value: OperatorRole;
  onChange: (v: OperatorRole) => void;
}) {
  const t = useT();
  return (
    <select
      id={props.id}
      aria-label={props.ariaLabel}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as OperatorRole)}
      style={{
        padding: "var(--space-8) var(--space-12)",
        borderRadius: "var(--radius-sm)",
        border: "1.5px solid var(--color-border)",
        fontFamily: "var(--font-body)",
        backgroundColor: "var(--color-surface)",
        color: "var(--color-ink)",
      }}
    >
      {OPERATOR_ROLES.map((r) => (
        <option key={r} value={r}>
          {t(r === "reception_admin" ? "staff.role.reception_admin" : "staff.role.nanuna")}
        </option>
      ))}
    </select>
  );
}
