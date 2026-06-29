"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { t } from "../../../../lib/i18n";
import {
  apiBase,
  getChild,
  isArchived,
  submitArchiveChild,
  type ChildResponse,
} from "../../../../lib/profiles/children";
import { ageYears } from "../children-list";

/**
 * Child profile view — us_edit_child_profile (Child profile view + Archive
 * confirmation + Archive-blocked notice + Archived state indicator flat screens).
 *
 * Reads the child by id from the mother's own active list (getChild) through
 * authzFetch, so a denial (401/403) redirects and another mother's data is NEVER
 * painted (EDGE-1; the backend RolesGuard + RLS are the real enforcement). An id
 * that is not in her active list resolves to a neutral not-found state — archived,
 * unknown, or not-hers are indistinguishable (anti-enumeration, EDGE-1).
 *
 * Required UI states, all reachable: loading, error (with retry), not-found,
 * ready. Archive runs an explicit confirmation step (AC-3) and routes the three
 * backend outcomes: archived (success → back to list), child_in_care (blocked
 * notice "release first", AC-5 — a 200 BODY status, not an HTTP error),
 * already_archived (idempotent neutral, EDGE-2). The Archived state indicator
 * (AC-4) renders when archivedAt is set.
 *
 * SENSITIVE child health data is handled with care: the photo is shown only as an
 * initials avatar (its Storage path never enters the DOM, URL, alt text, or title);
 * the sensitive section is explicitly labelled restricted (§M+2). All copy via
 * i18n (ka+en); tokens only; a11y: real headings, labelled regions, dialog with
 * aria-modal, status/alert live regions.
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "notFound" }
  | { phase: "ready"; child: ChildResponse };

type ArchiveUi =
  | { kind: "idle" }
  | { kind: "confirm" }
  | { kind: "archiving" }
  | { kind: "blocked" }
  | { kind: "error" }
  | { kind: "alreadyArchived" };

export function ChildProfile({ childId }: { childId: string }) {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const [archive, setArchive] = useState<ArchiveUi>({ kind: "idle" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/app/children/${childId}`,
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await getChild(childId, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", child: out.child });
      else if (out.status === "not_found") setState({ phase: "notFound" });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onConfirmArchive() {
    setArchive({ kind: "archiving" });
    try {
      const out = await submitArchiveChild(childId, { apiBase: apiBase(), fetch, authz });
      if (out.status === "archived" || out.status === "already_archived") {
        // Both are terminal-success from the owner's view; archived drops it from
        // the active list. already_archived is the idempotent neutral case (EDGE-2).
        if (out.status === "already_archived") {
          setArchive({ kind: "alreadyArchived" });
          return;
        }
        router.replace("/app/children");
        return;
      }
      if (out.status === "child_in_care") {
        setArchive({ kind: "blocked" }); // AC-5 — release first
        return;
      }
      if (out.status === "not_found") {
        setState({ phase: "notFound" });
        setArchive({ kind: "idle" });
        return;
      }
      setArchive({ kind: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setArchive({ kind: "error" });
    }
  }

  if (state.phase === "loading") {
    return (
      <p role="status" style={{ color: "var(--color-muted)" }}>
        {t("en", "children.view.loading")}
      </p>
    );
  }

  if (state.phase === "error") {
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
        <p style={{ margin: "0 0 var(--space-12)", color: "var(--color-error)" }}>
          {t("en", "children.view.error")}
        </p>
        <button type="button" className="btn-secondary" onClick={() => void load()}>
          {t("en", "children.view.retry")}
        </button>
      </div>
    );
  }

  if (state.phase === "notFound") {
    return (
      <div className="card" role="status" style={{ textAlign: "center" }}>
        <h1 style={{ margin: "0 0 var(--space-8)" }}>{t("en", "children.view.notFound.heading")}</h1>
        <p style={{ color: "var(--color-body)" }}>{t("en", "children.view.notFound.body")}</p>
        <Link href="/app/children" className="btn-primary" style={{ marginTop: "var(--space-16)" }}>
          {t("en", "children.view.backToList")}
        </Link>
      </div>
    );
  }

  const { child } = state;
  const np = t("en", "children.view.notProvided");
  const archived = isArchived(child);

  return (
    <div className="card" role="region" aria-label={t("en", "children.view.region")}>
      <header style={{ display: "flex", alignItems: "center", gap: "var(--space-16)" }}>
        <Avatar name={child.name} />
        <div>
          <h1 style={{ margin: 0 }}>{child.name}</h1>
          <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t("en", "children.view.age").replace("{n}", String(ageYears(child.dateOfBirth)))}
          </p>
        </div>
      </header>

      {/* Archived state indicator (AC-4) — badge + note, never colour alone (a11y). */}
      {archived && (
        <div
          role="status"
          style={{
            marginTop: "var(--space-16)",
            padding: "var(--space-12) var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--color-peach)",
            color: "var(--color-ink)",
          }}
        >
          <strong className="pill">{t("en", "children.view.archivedBadge")}</strong>
          <p style={{ margin: "var(--space-8) 0 0" }}>{t("en", "children.view.archivedNote")}</p>
        </div>
      )}

      <section
        style={{
          marginTop: "var(--space-24)",
          padding: "var(--space-16)",
          borderRadius: "var(--radius-md)",
          border: "1px solid var(--color-border)",
          backgroundColor: "var(--color-primary-tint)",
        }}
        aria-label={t("en", "children.view.sensitive.heading")}
      >
        <h2 style={{ display: "flex", gap: "var(--space-8)", fontSize: "18px" }}>
          <span aria-hidden="true">🔒</span>
          {t("en", "children.view.sensitive.heading")}
        </h2>
        <p className="field-hint">{t("en", "children.view.sensitive.note")}</p>
        <dl style={{ margin: 0 }}>
          <Row label={t("en", "children.add.allergies.label")} value={child.allergies ?? np} />
          <Row label={t("en", "children.add.medicalNotes.label")} value={child.medicalNotes ?? np} />
          <Row label={t("en", "children.add.specialNeeds.label")} value={child.specialNeeds ?? np} />
        </dl>
      </section>

      <dl style={{ marginTop: "var(--space-24)" }}>
        <Row label={t("en", "children.add.preferences.label")} value={child.preferences ?? np} />
      </dl>

      {/* Entry points to edit / archive (AC-3). Hidden once archived (no restore, D-4). */}
      {!archived && (
        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
          <Link href={`/app/children/${encodeURIComponent(child.id)}/edit`} className="btn-primary">
            {t("en", "children.view.edit")}
          </Link>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setArchive({ kind: "confirm" })}
          >
            {t("en", "children.view.archive")}
          </button>
        </div>
      )}

      <p style={{ marginTop: "var(--space-24)" }}>
        <Link href="/app/children">← {t("en", "children.view.backToList")}</Link>
      </p>

      {archive.kind === "confirm" && (
        <ConfirmDialog
          onConfirm={() => void onConfirmArchive()}
          onCancel={() => setArchive({ kind: "idle" })}
        />
      )}

      {archive.kind === "archiving" && (
        <p role="status" style={{ color: "var(--color-muted)", marginTop: "var(--space-16)" }}>
          {t("en", "children.archive.archiving")}
        </p>
      )}

      {archive.kind === "blocked" && (
        <BlockedNotice onDismiss={() => setArchive({ kind: "idle" })} />
      )}

      {archive.kind === "alreadyArchived" && (
        <p
          role="status"
          style={{ marginTop: "var(--space-16)", color: "var(--color-body)" }}
        >
          {t("en", "children.archive.alreadyArchived")}
        </p>
      )}

      {archive.kind === "error" && (
        <p role="alert" style={{ marginTop: "var(--space-16)", color: "var(--color-error)" }}>
          {t("en", "children.archive.error")}
        </p>
      )}
    </div>
  );
}

/**
 * Archive confirmation (AC-3). A modal dialog explaining the child is hidden but
 * history is kept; requires an explicit confirm. a11y: role=dialog, aria-modal,
 * labelled by its heading.
 */
function ConfirmDialog(props: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("en", "children.archive.confirm.heading")}
      style={{
        marginTop: "var(--space-24)",
        padding: "var(--space-16)",
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border)",
        backgroundColor: "var(--color-surface)",
      }}
    >
      <h2 style={{ margin: "0 0 var(--space-8)", fontSize: "18px" }}>
        {t("en", "children.archive.confirm.heading")}
      </h2>
      <p style={{ color: "var(--color-body)" }}>{t("en", "children.archive.confirm.body")}</p>
      <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-16)" }}>
        <button type="button" className="btn-primary" onClick={props.onConfirm}>
          {t("en", "children.archive.confirm.action")}
        </button>
        <button type="button" className="btn-secondary" onClick={props.onCancel}>
          {t("en", "children.archive.confirm.cancel")}
        </button>
      </div>
    </div>
  );
}

/** Archive-blocked notice (AC-5) — child is in care; release first. */
function BlockedNotice(props: { onDismiss: () => void }) {
  return (
    <div
      role="alert"
      style={{
        marginTop: "var(--space-24)",
        padding: "var(--space-16)",
        borderRadius: "var(--radius-md)",
        backgroundColor: "var(--pill-error-bg)",
      }}
    >
      <h2 style={{ margin: "0 0 var(--space-8)", fontSize: "18px", color: "var(--color-error)" }}>
        {t("en", "children.archive.blocked.heading")}
      </h2>
      <p style={{ color: "var(--color-error)" }}>{t("en", "children.archive.blocked.body")}</p>
      <button
        type="button"
        className="btn-secondary"
        onClick={props.onDismiss}
        style={{ marginTop: "var(--space-12)" }}
      >
        {t("en", "children.archive.blocked.dismiss")}
      </button>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ marginBottom: "var(--space-12)" }}>
      <dt style={{ fontSize: "13px", color: "var(--color-muted)" }}>{label}</dt>
      <dd style={{ margin: "var(--space-4) 0 0", color: "var(--color-body)" }}>{value}</dd>
    </div>
  );
}

/**
 * Initials avatar — the photo (sensitive) is NEVER embedded here: its Storage path
 * requires a signed URL and must not leak into the DOM (§M+2). Reuses the create
 * lane's approach so the sensitive path never reaches the client tree.
 */
function Avatar({ name }: { name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || "•";
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "56px",
        height: "56px",
        borderRadius: "var(--radius-pill)",
        backgroundColor: "var(--color-peach)",
        color: "var(--color-ink)",
        fontWeight: 600,
        fontSize: "22px",
        flexShrink: 0,
      }}
    >
      {initial}
    </span>
  );
}
