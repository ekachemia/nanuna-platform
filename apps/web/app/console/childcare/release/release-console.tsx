"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  submitRelease,
  validateConfirmToken,
  type ReleaseResult,
} from "../../../../lib/childcare/release";

/**
 * Release-to-the-registered-mother console (us_child_release; AC-1..AC-5,
 * EDGE-1..EDGE-4). Reception console Childcare area (/console/childcare/release),
 * role reception_admin / nanuna (ux.md). The release step of the J3 reception visit
 * lifecycle spine: it closes a child's chain of custody and triggers metering.
 *
 * The defining interaction (ux.md) is the MOTHER PIN/QR CONFIRM — a child is
 * released ONLY to the registered mother (§M+3.5). The operator first identifies the
 * child, then captures the mother's confirm token via two EQUIVALENT methods
 * (tabbed; PIN is the guaranteed accessible fallback, DL-2). On "Release to mother"
 * the token is validated server-side against the child's registered mother_id
 * (AC-2); reception cannot release without a captured token (AC-3) — there is NO
 * "release anyway" control (DL-1, D-4).
 *
 * Required states, all reachable + keyboard-operable (ux WCAG AA):
 *  - entry (busy submit is the loading state; empty child/token blocked by guard)
 *  - confirmation-mismatch block (AC-3 / EDGE-1 / EDGE-4) — NEUTRAL, role="alert",
 *    "Try again"; never discloses the code, the mother's name, or which check failed (DL-4)
 *  - released confirmation (AC-1/AC-4 terminal success) — check_out_at + metering note
 *  - already-released neutral state (EDGE-2 loser / EDGE-3) — not an error (DL-5)
 *  - transport error
 *
 * Single-submit guard (EDGE-2 defense-in-depth, ux DL / Interaction Details): the
 * button disables on click so a double click cannot fire two releases — the DB
 * guarded UPDATE (WHERE status='in_care') remains the authoritative one-check-out-
 * per-check-in guarantee. On a failed attempt the token field clears so a stale
 * value can't be reused (ux Interaction Details). All status colour is paired with
 * text + an icon, never colour alone (WCAG AA). All copy via i18n (ka+en); tokens
 * only. All calls route through authzFetch so a non-operator (403) is redirected to
 * /403 and never paints a result.
 */

type CaptureMethod = "qr" | "pin";

type Phase =
  | { kind: "entry" }
  | { kind: "released"; result: Extract<ReleaseResult, { status: "released" }> }
  | { kind: "already_released" }
  | { kind: "refused" };

export function ReleaseConsole() {
  const t = useT();
  const router = useRouter();
  const [childId, setChildId] = useState("");
  const [method, setMethod] = useState<CaptureMethod>("qr");
  const [token, setToken] = useState("");
  const [childError, setChildError] = useState<"release.error.childRequired" | null>(null);
  const [tokenError, setTokenError] = useState<"release.error.tokenRequired" | null>(null);
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "entry" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/childcare/release",
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return; // single-submit guard (EDGE-2 defense-in-depth)
    setServerError(false);

    const trimmedChild = childId.trim();
    const cErr = trimmedChild.length === 0 ? "release.error.childRequired" : null;
    const tErr = validateConfirmToken(token);
    setChildError(cErr);
    setTokenError(tErr);
    if (cErr || tErr) return;

    setSubmitting(true);
    try {
      const out = await submitRelease(trimmedChild, token, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") {
        if (out.result.status === "released") setPhase({ kind: "released", result: out.result });
        else if (out.result.status === "already_released") setPhase({ kind: "already_released" });
        else {
          // AC-3 / EDGE-1 / EDGE-4 — neutral refusal. Clear the token so a stale
          // value can't be reused (ux Interaction Details); the child stays in care.
          setToken("");
          setPhase({ kind: "refused" });
        }
      } else {
        setServerError(true);
      }
    } catch (err) {
      if (err instanceof AuthzRedirect) return; // redirected; stop, never paint
      setServerError(true);
    }
    setSubmitting(false);
  }

  /** Return to entry, keeping the selected child so the operator can re-capture. */
  function retry() {
    setPhase({ kind: "entry" });
    setServerError(false);
    setTokenError(null);
  }

  /** Fully reset for the next child (AC-5 — release another). */
  function releaseAnother() {
    setChildId("");
    setToken("");
    setChildError(null);
    setTokenError(null);
    setServerError(false);
    setPhase({ kind: "entry" });
  }

  if (phase.kind === "released") {
    return <ReleasedConfirmation result={phase.result} onAnother={releaseAnother} />;
  }
  if (phase.kind === "already_released") {
    return <AlreadyReleased onAnother={releaseAnother} />;
  }

  return (
    <section aria-label={t("release.title")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("release.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("release.subtitle")}
        </p>
      </header>

      {/* AC-3 / EDGE-1 / EDGE-4 — inline neutral refusal keeps the child context so the
          operator can immediately re-capture a correct token (ux DL-3). */}
      {phase.kind === "refused" && <MismatchBlock onRetry={retry} />}

      <form className="card" onSubmit={onSubmit} noValidate>
        <ChildField
          childId={childId}
          setChildId={setChildId}
          error={childError}
        />

        <h2 style={{ margin: "var(--space-24) 0 var(--space-4)", fontSize: "20px" }}>
          {t("release.confirm.heading")}
        </h2>
        <p style={{ color: "var(--color-muted)", margin: 0 }}>{t("release.confirm.help")}</p>

        {serverError && (
          <p
            role="alert"
            tabIndex={-1}
            className="field-error"
            style={{ margin: "var(--space-16) 0 0" }}
          >
            {t("release.error.server")}
          </p>
        )}

        <TokenCapture
          method={method}
          setMethod={setMethod}
          token={token}
          setToken={setToken}
          error={tokenError}
        />

        <p className="field-hint" style={{ margin: "var(--space-16) 0 0" }}>
          {t("release.reassurance")}
        </p>

        <button
          type="submit"
          className="btn-primary"
          style={{ marginTop: "var(--space-24)" }}
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? t("release.submitting") : t("release.submit")}
        </button>
      </form>
    </section>
  );
}

/** Read-only-intent child identity field (ux child context card). */
function ChildField(props: {
  childId: string;
  setChildId: (v: string) => void;
  error: "release.error.childRequired" | null;
}) {
  const t = useT();
  const id = useId();
  const errId = `${id}-err`;
  const showErr = props.error !== null;
  return (
    <div className="field">
      <label htmlFor={id}>{t("release.child.label")}</label>
      <input
        id={id}
        value={props.childId}
        onChange={(e) => props.setChildId(e.target.value)}
        aria-invalid={showErr ? true : undefined}
        aria-describedby={showErr ? errId : undefined}
      />
      <span className="field-hint">{t("release.child.help")}</span>
      {showErr && (
        <span id={errId} role="alert" className="field-error">
          {t(props.error!)}
        </span>
      )}
    </div>
  );
}

/**
 * Mother-confirmation capture — two EQUIVALENT methods (tabbed, DL-2). PIN is the
 * guaranteed accessible/no-camera fallback. Both feed the same token field so the
 * server sees one confirmToken regardless of method. Tabs are keyboard-operable and
 * expose aria-selected; switching tabs preserves nothing sensitive (the field is
 * shared). No live camera here — the QR tab accepts a scanned/pasted payload, which
 * keeps the capture testable and never blocks on camera permission (ux empty state).
 */
function TokenCapture(props: {
  method: CaptureMethod;
  setMethod: (m: CaptureMethod) => void;
  token: string;
  setToken: (v: string) => void;
  error: "release.error.tokenRequired" | null;
}) {
  const t = useT();
  const id = useId();
  const errId = `${id}-err`;
  const fieldId = `${id}-field`;
  const showErr = props.error !== null;
  const isQr = props.method === "qr";

  return (
    <div style={{ marginTop: "var(--space-16)" }}>
      <div role="tablist" aria-label={t("release.confirm.heading")} style={{ display: "flex", gap: "var(--space-8)" }}>
        <button
          type="button"
          role="tab"
          aria-selected={isQr}
          className={isQr ? "btn-primary" : "btn-secondary"}
          onClick={() => props.setMethod("qr")}
        >
          {t("release.tab.qr")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isQr}
          className={!isQr ? "btn-primary" : "btn-secondary"}
          onClick={() => props.setMethod("pin")}
        >
          {t("release.tab.pin")}
        </button>
      </div>

      <div className="field" style={{ marginTop: "var(--space-12)" }}>
        <label htmlFor={fieldId}>{isQr ? t("release.qr.label") : t("release.pin.label")}</label>
        <input
          id={fieldId}
          value={props.token}
          // PIN entry is numeric-friendly on a desk tablet; QR accepts the decoded payload.
          inputMode={isQr ? "text" : "numeric"}
          autoComplete="off"
          onChange={(e) => props.setToken(e.target.value)}
          aria-invalid={showErr ? true : undefined}
          aria-describedby={showErr ? errId : undefined}
        />
        <span className="field-hint">{isQr ? t("release.qr.help") : t("release.pin.help")}</span>
        {showErr && (
          <span id={errId} role="alert" className="field-error">
            {t(props.error!)}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * AC-3 / EDGE-1 / EDGE-4 — the confirmation-mismatch block. A single NEUTRAL message
 * covers wrong-mother, wrong-child, and expired/reused; it NEVER discloses the code,
 * the registered mother's name, or which check failed (DL-4). role="alert" so it is
 * announced immediately; icon + text (never colour alone). The child stays in care.
 */
function MismatchBlock({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div
      role="alert"
      className="card"
      style={{
        marginBottom: "var(--space-24)",
        borderColor: "var(--color-error)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-12)",
      }}
    >
      <h2 style={{ margin: 0, display: "flex", gap: "var(--space-8)", color: "var(--color-error)" }}>
        <span aria-hidden="true">⚠️</span>
        <span>{t("release.refused.heading")}</span>
      </h2>
      <p style={{ margin: 0, color: "var(--color-body)" }}>{t("release.refused.body")}</p>
      <button type="button" className="btn-primary" style={{ alignSelf: "flex-start" }} onClick={onRetry}>
        {t("release.refused.retry")}
      </button>
    </div>
  );
}

/** AC-1 / AC-4 terminal success — released, check_out_at stamped, metering triggered. */
function ReleasedConfirmation(props: {
  result: Extract<ReleaseResult, { status: "released" }>;
  onAnother: () => void;
}) {
  const t = useT();
  const { result } = props;
  return (
    <section aria-label={t("release.done.heading")}>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: "var(--space-12)" }}>
        <h1
          tabIndex={-1}
          style={{ margin: 0, fontSize: "var(--space-32)", display: "flex", gap: "var(--space-8)" }}
        >
          <span aria-hidden="true">✅</span>
          <span>{t("release.done.heading")}</span>
        </h1>
        <span className="pill pill--settled" style={{ alignSelf: "flex-start" }}>
          <span aria-hidden="true">✅ </span>
          {t("release.done.heading")}
        </span>
        <p style={{ margin: 0, color: "var(--color-body)" }}>
          <code>{result.childId}</code>
        </p>
        <p style={{ margin: 0, color: "var(--color-muted)" }}>
          {t("release.done.at")}: <time dateTime={result.checkOutAt}>{result.checkOutAt}</time>
        </p>
        {/* AC-4 — the childcare line item is computed + posted by us_childcare_metering;
            this screen only confirms the metering was triggered. */}
        <p style={{ margin: 0, color: "var(--color-body)" }}>{t("release.done.metering")}</p>
        <div style={{ display: "flex", gap: "var(--space-12)", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary" onClick={props.onAnother}>
            {t("release.done.another")}
          </button>
          <Link href="/console/today" className="btn-primary">
            {t("release.done.back")}
          </Link>
        </div>
      </div>
    </section>
  );
}

/**
 * EDGE-2 concurrent loser / EDGE-3 already-released — a NEUTRAL state, NOT an error
 * (DL-5). No second check_out_at was written; a retry or double-tap is never alarming.
 */
function AlreadyReleased({ onAnother }: { onAnother: () => void }) {
  const t = useT();
  return (
    <section aria-label={t("release.already.heading")}>
      <div
        role="status"
        className="card"
        style={{ display: "flex", flexDirection: "column", gap: "var(--space-12)" }}
      >
        <h1 style={{ margin: 0, fontSize: "var(--space-32)", display: "flex", gap: "var(--space-8)" }}>
          <span aria-hidden="true">ℹ️</span>
          <span>{t("release.already.heading")}</span>
        </h1>
        <p style={{ margin: 0, color: "var(--color-body)" }}>{t("release.already.body")}</p>
        <div style={{ display: "flex", gap: "var(--space-12)", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary" onClick={onAnother}>
            {t("release.done.another")}
          </button>
          <Link href="/console/today" className="btn-primary">
            {t("release.done.back")}
          </Link>
        </div>
      </div>
    </section>
  );
}
