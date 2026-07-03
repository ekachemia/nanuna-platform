"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../lib/auth/authz-fetch";
import { useT } from "../../lib/i18n/locale-context";
import {
  apiBase,
  loadDashboard,
  type DashboardChild,
} from "../../lib/childcare/dashboard";

/**
 * Caregiver dashboard — us_nanuna_dashboard (J5 landing, role: nanuna; AC-1, EDGE-1,
 * EDGE-4). This is the SEPARATE caregiver app area (/caregiver), deliberately with NO
 * navigation to any reception/billing surface (ux DL-1; AC-5 no billing — structural).
 *
 * Loads GET /v1/childcare/dashboard through authzFetch so a denial (401/403) redirects
 * and another caregiver's data is NEVER painted (AC-3 UI gate; the backend RolesGuard
 * + RLS are the real enforcement). The list is exactly her current in_care assignments
 * — the server scopes by auth.uid() (§3); the client never sends a caregiver id (ux DL-3).
 *
 * Required UI states, all reachable + keyboard-operable (ux WCAG AA):
 *  - loading (role=status)
 *  - empty (EDGE-1) — a distinct calm screen, never an error, never a leak (ux DL-6)
 *  - error (role=alert) with retry
 *  - populated — a navigable list of child cards with glanceable safety badges (ux DL-2)
 *
 * Safety badges (allergy / medical / special-needs) are icon + TEXT, never colour alone
 * (WCAG AA, ux DL-2) — a life-critical allergy must be visible at a glance. All copy via
 * i18n (ka+en, useT()); design tokens only.
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; children: DashboardChild[] };

export function CaregiverDashboard() {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/caregiver",
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await loadDashboard({ apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", children: out.children });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop, never paint
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label={t("caregiver.dashboard.region")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ margin: 0 }}>{t("caregiver.dashboard.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("caregiver.dashboard.subtitle")}
        </p>
      </header>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("caregiver.dashboard.loading")}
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
            {t("caregiver.dashboard.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("caregiver.dashboard.retry")}
          </button>
        </div>
      )}

      {state.phase === "ready" && state.children.length === 0 && <EmptyState />}

      {state.phase === "ready" && state.children.length > 0 && (
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-12)",
          }}
        >
          {state.children.map((c) => (
            <li key={c.custodyId}>
              <ChildCard child={c} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** EDGE-1 — a distinct, calm empty screen (ux DL-6), never an error or a leak. */
function EmptyState() {
  const t = useT();
  return (
    <div
      role="status"
      className="card"
      style={{ textAlign: "center", color: "var(--color-body)" }}
    >
      <p aria-hidden="true" style={{ fontSize: "var(--space-48)", margin: 0 }}>
        🧸
      </p>
      <h2 style={{ margin: "var(--space-12) 0 var(--space-8)", fontSize: "20px" }}>
        {t("caregiver.empty.heading")}
      </h2>
      <p style={{ margin: 0, color: "var(--color-muted)" }}>{t("caregiver.empty.body")}</p>
    </div>
  );
}

/** One tappable child card: photo initial, name, age, time in care, safety badges. */
function ChildCard({ child }: { child: DashboardChild }) {
  const t = useT();
  return (
    <Link
      href={`/caregiver/child/${encodeURIComponent(child.childId)}`}
      className="card"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-16)",
        color: "var(--color-ink)",
      }}
    >
      <Avatar name={child.name} hasPhoto={Boolean(child.photoUrl)} />
      <span style={{ flex: 1 }}>
        <strong style={{ display: "block" }}>{child.name}</strong>
        <span style={{ color: "var(--color-muted)", fontSize: "13px" }}>
          {t("caregiver.dashboard.age").replace("{n}", String(child.ageYears))}
          {" · "}
          {t("caregiver.dashboard.inCareSince").replace(
            "{time}",
            formatTime(child.inCareSince),
          )}
        </span>
        <SafetyBadges flags={child.safetyFlags} />
      </span>
    </Link>
  );
}

/** Glanceable safety flags — icon + TEXT, never colour alone (WCAG AA, ux DL-2). */
export function SafetyBadges({
  flags,
}: {
  flags: DashboardChild["safetyFlags"];
}) {
  const t = useT();
  const badges: { on: boolean; icon: string; label: string }[] = [
    { on: flags.hasAllergies, icon: "⚠️", label: t("caregiver.badge.allergy") },
    { on: flags.hasMedical, icon: "➕", label: t("caregiver.badge.medical") },
    {
      on: flags.hasSpecialNeeds,
      icon: "★",
      label: t("caregiver.badge.specialNeeds"),
    },
  ];
  const shown = badges.filter((b) => b.on);
  if (shown.length === 0) return null;
  return (
    <span
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "var(--space-8)",
        marginTop: "var(--space-8)",
      }}
    >
      {shown.map((b) => (
        <span key={b.label} className="pill pill--error">
          <span aria-hidden="true">{b.icon} </span>
          {b.label}
        </span>
      ))}
    </span>
  );
}

/** Neutral avatar; the sensitive photo path is never embedded in the DOM (§M+2). */
function Avatar({ name, hasPhoto }: { name: string; hasPhoto: boolean }) {
  const initial = name.trim().charAt(0).toUpperCase() || "•";
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "48px",
        height: "48px",
        borderRadius: "var(--radius-pill)",
        backgroundColor: hasPhoto ? "var(--color-primary-tint)" : "var(--color-peach)",
        color: "var(--color-ink)",
        fontWeight: 600,
        flexShrink: 0,
      }}
    >
      {initial}
    </span>
  );
}

/** Locale-neutral short time (HH:MM) from an ISO timestamp; never throws. */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}
