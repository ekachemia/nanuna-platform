"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  allBlocked,
  apiBase,
  partitionResults,
  submitCheckin,
  validateChildIds,
  type BlockedResult,
  type CheckedInResult,
  type CheckinChildResult,
  type CheckinResponse,
  type CheckinSelectionError,
} from "../../../../lib/childcare/checkin";

/**
 * Child check-in console (us_child_checkin_assign; AC-1..AC-6, EDGE-1..EDGE-4).
 *
 * Flow (ux.md Screen Inventory): the operator enters the present child(ren)'s IDs
 * (this story's backend surface takes childIds and resolves the mother + her open
 * visit + the caregiver server-side, §3 — there is no mother/child search, so we do
 * NOT invent one, mirroring the reception desk and Today / Arrivals), then presses
 * "Check in". The system auto-assigns an under-capacity Nanuna per child (AC-2, D-1)
 * — reception never picks a caregiver. Each child resolves INDEPENDENTLY (AC-5): the
 * result screen itemizes per-child assigned vs blocked rows; a single child collapses
 * straight into the in-care confirmation (ux Q-3).
 *
 * Required states, all reachable + keyboard-operable (ux WCAG AA):
 *  - entry (loading skeleton is the busy submit; empty = no ids)
 *  - no-open-visit full-screen notice (EDGE-3) — role="alert", a way back, no control
 *  - whole-screen ratio-cap / no-caregiver block (AC-3/EDGE-4) — "No child was checked in"
 *  - per-child result list (AC-5) — assigned rows + blocked rows (already_in_care /
 *    ratio_cap_reached / child_archived / not_found)
 *  - in-care confirmation (AC-1 terminal success)
 *  - transport error
 *
 * Single-submit guard (EDGE-1/EDGE-2 defense-in-depth, ux DL-4): the button disables
 * on click so a double click cannot fire two check-ins — the DB partial-unique index
 * + advisory-lock cap check remain the authoritative guarantees. All status colour is
 * paired with text + an icon, never colour alone (WCAG AA). All copy via i18n (ka+en);
 * tokens only. All calls route through authzFetch so a non-operator (403) is redirected
 * to /403 and never paints a result.
 */

/** i18n label for each blocked per-child outcome (text, never colour alone). */
const BLOCKED_LABEL: Record<BlockedResult["status"], MessageKey> = {
  ratio_cap_reached: "checkin.blocked.ratioCap",
  already_in_care: "checkin.blocked.alreadyInCare",
  child_archived: "checkin.blocked.childArchived",
  not_found: "checkin.blocked.notFound",
};

type Phase =
  | { kind: "entry" }
  | { kind: "no_open_visit" }
  | { kind: "result"; response: CheckinResponse };

export function CheckinConsole() {
  const t = useT();
  const router = useRouter();
  // A stable list of child-id inputs; starts with one empty row.
  const [childIds, setChildIds] = useState<string[]>([""]);
  const [selectionError, setSelectionError] = useState<CheckinSelectionError | null>(null);
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "entry" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/childcare/checkin",
  };

  /** Trimmed, non-empty ids the operator actually entered. */
  function collectIds(): string[] {
    return childIds.map((v) => v.trim()).filter((v) => v.length > 0);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return; // single-submit guard (EDGE-1/EDGE-2)
    setServerError(false);
    setSelectionError(null);

    const ids = collectIds();
    const err = validateChildIds(ids);
    setSelectionError(err);
    if (err) return;

    setSubmitting(true);
    try {
      const out = await submitCheckin(ids, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setPhase({ kind: "result", response: out.response });
      else if (out.status === "no_open_visit") setPhase({ kind: "no_open_visit" });
      else setServerError(true);
    } catch (err2) {
      if (err2 instanceof AuthzRedirect) return; // redirected; stop
      setServerError(true);
    }
    setSubmitting(false);
  }

  function reset() {
    setPhase({ kind: "entry" });
    setServerError(false);
    setSelectionError(null);
  }

  if (phase.kind === "no_open_visit") {
    return <NoOpenVisitNotice />;
  }

  if (phase.kind === "result") {
    return <CheckinResult response={phase.response} onRetry={reset} />;
  }

  return (
    <section aria-label={t("checkin.title")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("checkin.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("checkin.subtitle")}
        </p>
      </header>

      <form className="card" onSubmit={onSubmit} noValidate>
        <h2 style={{ marginTop: 0, fontSize: "20px" }}>{t("checkin.select.heading")}</h2>
        <p style={{ color: "var(--color-muted)" }}>{t("checkin.select.help")}</p>

        {serverError && (
          <p role="alert" tabIndex={-1} className="field-error" style={{ marginBottom: "var(--space-16)" }}>
            {t("checkin.error.server")}
          </p>
        )}

        <ChildIdRows
          childIds={childIds}
          setChildIds={setChildIds}
          selectionError={selectionError}
        />

        <button
          type="button"
          className="btn-secondary"
          style={{ marginTop: "var(--space-12)" }}
          onClick={() => setChildIds((rows) => [...rows, ""])}
        >
          {t("checkin.child.add")}
        </button>

        {/* Assignment is automatic (D-1) — surfaced so the operator knows they don't pick. */}
        <p className="field-hint" style={{ margin: "var(--space-16) 0 0" }}>
          {t("checkin.autoAssign.note")}
        </p>

        <button
          type="submit"
          className="btn-primary"
          style={{ marginTop: "var(--space-24)" }}
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? t("checkin.submitting") : t("checkin.submit")}
        </button>
      </form>
    </section>
  );
}

/** The editable list of child-id inputs. */
function ChildIdRows(props: {
  childIds: string[];
  setChildIds: (updater: (rows: string[]) => string[]) => void;
  selectionError: CheckinSelectionError | null;
}) {
  const t = useT();
  const { childIds, setChildIds, selectionError } = props;
  const baseId = useId();
  // The selection error attaches to the (first) field so a screen reader reaches it.
  const errId = `${baseId}-err`;

  return (
    <fieldset aria-label={t("checkin.select.heading")} style={{ border: "none", padding: 0, margin: 0 }}>
      {childIds.map((value, i) => {
        const fieldId = `${baseId}-${i}`;
        const showErr = selectionError !== null && i === 0;
        return (
          <div className="field" key={fieldId} style={{ display: "flex", gap: "var(--space-8)", alignItems: "flex-end" }}>
            <div style={{ flex: 1 }}>
              <label htmlFor={fieldId}>{t("checkin.child.label")}</label>
              <input
                id={fieldId}
                value={value}
                onChange={(e) =>
                  setChildIds((rows) => rows.map((r, j) => (j === i ? e.target.value : r)))
                }
                aria-invalid={showErr ? true : undefined}
                aria-describedby={showErr ? errId : undefined}
              />
            </div>
            {childIds.length > 1 && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setChildIds((rows) => rows.filter((_, j) => j !== i))}
              >
                {t("checkin.child.remove")}
              </button>
            )}
          </div>
        );
      })}
      {selectionError && (
        <span id={errId} role="alert" className="field-error">
          {t(selectionError)}
        </span>
      )}
    </fieldset>
  );
}

/** EDGE-3 — the mother has no open visit; the screen cannot proceed. */
function NoOpenVisitNotice() {
  const t = useT();
  return (
    <section aria-label={t("checkin.title")}>
      <div
        role="alert"
        className="card"
        style={{ display: "flex", flexDirection: "column", gap: "var(--space-12)" }}
      >
        <h1 style={{ margin: 0, fontSize: "var(--space-32)", display: "flex", gap: "var(--space-8)" }}>
          <span aria-hidden="true">⚠️</span>
          <span>{t("checkin.noOpenVisit.heading")}</span>
        </h1>
        <p style={{ margin: 0, color: "var(--color-body)" }}>{t("checkin.noOpenVisit.body")}</p>
        <Link href="/console/today" className="btn-primary" style={{ alignSelf: "flex-start" }}>
          {t("checkin.noOpenVisit.back")}
        </Link>
      </div>
    </section>
  );
}

/** The per-child result screen (AC-5) — whole-screen block, mixed list, or confirmation. */
function CheckinResult(props: { response: CheckinResponse; onRetry: () => void }) {
  const t = useT();
  const { results } = props.response;
  const { checkedIn, blocked } = partitionResults(results);

  // AC-3 / EDGE-4 — nothing checked in ⇒ the whole-screen ratio-cap / no-caregiver block.
  if (allBlocked(results)) {
    return <CapBlock onRetry={props.onRetry} />;
  }

  // Single successful child collapses into the in-care confirmation (ux Q-3).
  const singleConfirmation = checkedIn.length === results.length && checkedIn.length >= 1;

  return (
    <section aria-label={t("checkin.result.heading")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1
          tabIndex={-1}
          style={{ fontSize: "var(--space-32)", margin: 0, display: "flex", gap: "var(--space-8)" }}
        >
          <span aria-hidden="true">{singleConfirmation ? "✅" : "ℹ️"}</span>
          <span>{singleConfirmation ? t("checkin.confirm.heading") : t("checkin.result.heading")}</span>
        </h1>
        {blocked.length > 0 && (
          <p role="status" style={{ color: "var(--color-warning)", margin: "var(--space-8) 0 0" }}>
            {t("checkin.result.mixedHeading")}
          </p>
        )}
      </header>

      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "var(--space-12)" }}>
        {checkedIn.map((r) => (
          <AssignedRow key={r.childId} result={r} />
        ))}
        {blocked.map((r) => (
          <BlockedRow key={r.childId} result={r} />
        ))}
      </ul>

      <Link href="/console/today" className="btn-primary" style={{ marginTop: "var(--space-24)", display: "inline-block" }}>
        {t("checkin.result.viewVisit")}
      </Link>
    </section>
  );
}

/** A successful per-child row: child → assigned caregiver + check-in time (AC-1/AC-2). */
function AssignedRow({ result }: { result: CheckedInResult }) {
  const t = useT();
  return (
    <li className="card" style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
      <span className="pill pill--settled" style={{ alignSelf: "flex-start" }}>
        <span aria-hidden="true">✅ </span>
        {t("checkin.result.assigned")}
      </span>
      <p style={{ margin: "var(--space-8) 0 0", color: "var(--color-ink)", fontWeight: 600 }}>
        <code>{result.childId}</code>
      </p>
      <p style={{ margin: 0, color: "var(--color-body)" }}>
        {t("checkin.result.assignedTo")}: <code>{result.nanunaId}</code>
      </p>
      <p style={{ margin: 0, color: "var(--color-muted)" }}>
        {t("checkin.result.at")}: <time dateTime={result.checkInAt}>{result.checkInAt}</time>
      </p>
    </li>
  );
}

/** A blocked per-child row: text + icon explain why (never colour alone) (AC-3/AC-4). */
function BlockedRow({ result }: { result: BlockedResult }) {
  const t = useT();
  return (
    <li className="card" role="alert" style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
      <span className="pill pill--error" style={{ alignSelf: "flex-start" }}>
        <span aria-hidden="true">⚠️ </span>
        {t("checkin.result.blocked")}
      </span>
      <p style={{ margin: "var(--space-8) 0 0", color: "var(--color-ink)", fontWeight: 600 }}>
        <code>{result.childId}</code>
      </p>
      <p style={{ margin: 0, color: "var(--color-error)" }}>{t(BLOCKED_LABEL[result.status])}</p>
    </li>
  );
}

/** AC-3 / EDGE-4 — the whole-screen "No caregiver available" block. */
function CapBlock({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <section aria-label={t("checkin.capBlock.heading")}>
      <div
        role="alert"
        className="card"
        style={{ display: "flex", flexDirection: "column", gap: "var(--space-12)" }}
      >
        <h1 style={{ margin: 0, fontSize: "var(--space-32)", display: "flex", gap: "var(--space-8)" }}>
          <span aria-hidden="true">⚠️</span>
          <span>{t("checkin.capBlock.heading")}</span>
        </h1>
        <p style={{ margin: 0, color: "var(--color-body)" }}>{t("checkin.capBlock.body")}</p>
        {/* AC-3 — nothing was created; make that unambiguous (ux DL-3). */}
        <p style={{ margin: 0, fontWeight: 600, color: "var(--color-ink)" }}>
          {t("checkin.capBlock.reassurance")}
        </p>
        <div style={{ display: "flex", gap: "var(--space-12)", flexWrap: "wrap" }}>
          <button type="button" className="btn-primary" onClick={onRetry}>
            {t("checkin.capBlock.retry")}
          </button>
          <Link href="/console/today" className="btn-secondary">
            {t("checkin.capBlock.back")}
          </Link>
        </div>
      </div>
    </section>
  );
}
