"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../lib/i18n";
import { apiBase, listChildren, type ChildResponse } from "../../../lib/profiles/children";

/**
 * Children list — us_create_child_profile (Children list flat screen; AC-1 landing,
 * AC-3 scope, AC-5 multiple). Loads GET /v1/profiles/children through authzFetch so
 * a denial (401/403) redirects and another mother's data is NEVER painted (AC-3 UI
 * gate; the backend RolesGuard + RLS are the real enforcement). The list is the
 * mother's own active children only — the server scopes by auth.uid() (§3).
 *
 * Required UI states, all reachable: loading, empty (AC-5 entry), error (with
 * retry), populated. All copy via i18n (ka+en); tokens only; a11y: a real list
 * with labelled rows; the photo (sensitive) is shown as an opaque avatar — its
 * Storage path is never placed in a URL or alt text (§M+2).
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; children: ChildResponse[] };

/** Age in whole years from an ISO date — locale-formatted via the {n} placeholder. */
export function ageYears(dateOfBirth: string, now: Date = new Date()): number {
  const dob = new Date(`${dateOfBirth}T00:00:00.000Z`);
  if (Number.isNaN(dob.getTime())) return 0;
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age -= 1;
  return Math.max(0, age);
}

export function ChildrenList() {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/app/children",
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await listChildren({ apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", children: out.children });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // redirected; stop, don't show an error
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label={t("en", "children.list.region")}>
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
          <h1 style={{ margin: 0 }}>{t("en", "children.list.title")}</h1>
          <p lang="ka" style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t(DEFAULT_LOCALE, "children.list.title")}
          </p>
          <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t("en", "children.list.subtitle")}
          </p>
        </div>
        <Link href="/app/children/new" className="btn-primary">
          {t("en", "children.list.add")}
        </Link>
      </header>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("en", "children.list.loading")}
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
            {t("en", "children.list.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("en", "children.list.retry")}
          </button>
        </div>
      )}

      {state.phase === "ready" && state.children.length === 0 && (
        <div
          role="status"
          className="card"
          style={{ textAlign: "center", color: "var(--color-body)" }}
        >
          <p style={{ marginBottom: "var(--space-16)" }}>{t("en", "children.list.empty")}</p>
          <Link href="/app/children/new" className="btn-primary">
            {t("en", "children.list.add")}
          </Link>
        </div>
      )}

      {state.phase === "ready" && state.children.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {state.children.map((c) => (
            <li key={c.id}>
              <Link
                href={`/app/children/${encodeURIComponent(c.id)}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--space-16)",
                  padding: "var(--space-16)",
                  borderBottom: "1px solid var(--color-border)",
                  color: "var(--color-ink)",
                }}
              >
                <Avatar name={c.name} hasPhoto={Boolean(c.photoUrl)} />
                <span>
                  <strong style={{ display: "block" }}>{c.name}</strong>
                  <span style={{ color: "var(--color-muted)", fontSize: "13px" }}>
                    {t("en", "children.list.age").replace("{n}", String(ageYears(c.dateOfBirth)))}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Neutral avatar. When a photo exists we DO NOT embed its Storage path here (it is
 * sensitive and requires a signed URL — out of scope for create); we show the
 * initials placeholder either way so the path never leaks into the DOM (§M+2).
 */
export function Avatar({ name, hasPhoto }: { name: string; hasPhoto: boolean }) {
  const initial = name.trim().charAt(0).toUpperCase() || "•";
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "40px",
        height: "40px",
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
