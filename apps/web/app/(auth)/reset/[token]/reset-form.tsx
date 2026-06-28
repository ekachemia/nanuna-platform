"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { DEFAULT_LOCALE, t, type MessageKey } from "../../../../lib/i18n";
import {
  apiBase,
  submitReset,
  validateReset,
  type ResetFieldErrors,
} from "../../../../lib/identity/login";

/**
 * Set-new-password form (us_mother_login, AC-6 / EDGE-2). The emailed reset link
 * lands at /reset/:token carrying the single-use Supabase recovery token_hash;
 * the form forwards it (plus the new password) to POST /v1/identity/reset-password,
 * which exchanges the token SERVER-SIDE (auth.verifyOtp recovery), sets the hash,
 * and clears the lockout. Reachable states:
 *   form            -> two password fields with inline validation (min 8 + match)
 *   password_updated-> Reset success + log-in CTA (AC-6)
 *   expired_or_used / invalid -> Reset-failed notice + "request a new link" (EDGE-2)
 *   error           -> transport fault, form stays editable (distinct from EDGE-2)
 *
 * All copy via i18n (ka+en); tokens only; a11y: real labels, aria-invalid +
 * describedby, password show/hide with aria-pressed, role=status/alert panels.
 */

type Phase = "form" | "success" | "failed";

export function ResetForm({ tokenHash }: { tokenHash: string }) {
  const [phase, setPhase] = useState<Phase>("form");
  const [values, setValues] = useState({ password: "", confirm: "" });
  const [errors, setErrors] = useState<ResetFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const ids = { password: useId(), confirm: useId() };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateReset(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    const out = await submitReset(
      { tokenHash, password: values.password },
      { fetch, apiBase: apiBase() },
    );
    setSubmitting(false);

    if (out.status === "password_updated") setPhase("success");
    else if (out.status === "expired_or_used" || out.status === "invalid") setPhase("failed");
    else setServerError(true);
  }

  if (phase === "success") {
    return (
      <div className="card" role="status" aria-label={t("en", "reset.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)", color: "var(--color-success)" }}>
          {t("en", "reset.success.title")}
        </h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "reset.success.title")}
        </p>
        <Link href="/login" className="btn-primary" style={{ width: "100%" }}>
          {t("en", "reset.success.login")}
        </Link>
      </div>
    );
  }

  if (phase === "failed") {
    return (
      <div className="card" role="alert" aria-label={t("en", "reset.failed.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "reset.failed.title")}</h1>
        <p>{t("en", "reset.failed.body")}</p>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "reset.failed.body")}
        </p>
        <Link href="/forgot" className="btn-primary" style={{ width: "100%" }}>
          {t("en", "reset.failed.requestNew")}
        </Link>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "reset.region")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "reset.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "reset.title")}
      </p>

      {serverError && (
        <p
          role="alert"
          tabIndex={-1}
          style={{
            padding: "var(--space-12) var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--pill-error-bg)",
            color: "var(--color-error)",
            margin: "0 0 var(--space-16)",
          }}
        >
          {t("en", "reset.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <PasswordField
          id={ids.password}
          name="password"
          labelKey="reset.password.label"
          hintKey="reset.password.hint"
          value={values.password}
          errorKey={errors.password}
          show={showPassword}
          onToggleShow={() => setShowPassword((v) => !v)}
          onChange={(v) => setValues((s) => ({ ...s, password: v }))}
        />
        <PasswordField
          id={ids.confirm}
          name="confirm"
          labelKey="reset.confirm.label"
          value={values.confirm}
          errorKey={errors.confirm}
          show={showPassword}
          onChange={(v) => setValues((s) => ({ ...s, confirm: v }))}
        />
        <button
          type="submit"
          className="btn-primary"
          style={{ width: "100%" }}
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? t("en", "reset.submitting") : t("en", "reset.submit")}
        </button>
      </form>
    </div>
  );
}

/** A labelled password field with an optional show/hide toggle. */
function PasswordField(props: {
  id: string;
  name: string;
  labelKey: MessageKey;
  hintKey?: MessageKey;
  value: string;
  errorKey?: MessageKey;
  show: boolean;
  onToggleShow?: () => void;
  onChange: (v: string) => void;
}) {
  const errId = `${props.id}-err`;
  const hintId = `${props.id}-hint`;
  const describedBy =
    [props.hintKey ? hintId : null, props.errorKey ? errId : null].filter(Boolean).join(" ") ||
    undefined;

  return (
    <div className="field">
      <label htmlFor={props.id}>{t("en", props.labelKey)}</label>
      <div style={{ display: "flex", gap: "var(--space-8)" }}>
        <input
          id={props.id}
          name={props.name}
          type={props.show ? "text" : "password"}
          autoComplete="new-password"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          aria-invalid={props.errorKey ? true : undefined}
          aria-describedby={describedBy}
          style={{ flex: 1 }}
        />
        {props.onToggleShow && (
          <button
            type="button"
            className="btn-secondary"
            aria-pressed={props.show}
            aria-label={
              props.show ? t("en", "login.password.hide") : t("en", "login.password.show")
            }
            onClick={props.onToggleShow}
          >
            {props.show ? t("en", "login.password.hide") : t("en", "login.password.show")}
          </button>
        )}
      </div>
      {props.hintKey && (
        <span id={hintId} className="field-hint">
          {t("en", props.hintKey)}
        </span>
      )}
      {props.errorKey && (
        <span id={errId} role="alert" className="field-error">
          {t("en", props.errorKey)}
        </span>
      )}
    </div>
  );
}
