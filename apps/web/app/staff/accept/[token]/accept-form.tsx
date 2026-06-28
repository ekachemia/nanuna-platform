"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { DEFAULT_LOCALE, t, type MessageKey } from "../../../../lib/i18n";
import {
  apiBase,
  submitSetPassword,
  validateSetPassword,
  type SetPasswordFieldErrors,
} from "../../../../lib/identity/staff";

/**
 * Set-password (staff invitee) — us_staff_accounts AC-2 / EDGE-3. The emailed
 * invite link lands at /staff/accept/:token carrying the single-use Supabase
 * invite token_hash; the form forwards it (plus the new password) to
 * POST /v1/identity/staff/set-password, which exchanges the token SERVER-SIDE,
 * sets the hash, makes the account usable, and audits staff.password_set.
 *
 * This is NOT an admin screen — it is driven by the token, before the invitee can
 * log in, so it lives outside the (console) area and does not use authzFetch.
 *
 * Reachable states:
 *   form     -> two password fields, inline validation (min 8 + match)
 *   success  -> "Password set" + log-in CTA (AC-2)
 *   expired  -> "Invite expired" notice (EDGE-3); admin re-issues out of band
 *   error    -> transport fault, form stays editable (distinct from EDGE-3)
 *
 * All copy via i18n (ka+en); tokens only; a11y: real labels, aria-invalid +
 * describedby, password show/hide with aria-pressed, role=status/alert panels.
 */

type Phase = "form" | "success" | "expired";

export function StaffAcceptForm({ tokenHash }: { tokenHash: string }) {
  const [phase, setPhase] = useState<Phase>("form");
  const [values, setValues] = useState({ password: "", confirm: "" });
  const [errors, setErrors] = useState<SetPasswordFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const ids = { password: useId(), confirm: useId() };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateSetPassword(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    const out = await submitSetPassword(
      { tokenHash, password: values.password },
      { fetch, apiBase: apiBase() },
    );
    setSubmitting(false);

    if (out.status === "password_set") setPhase("success");
    else if (out.status === "invite_expired_or_used") setPhase("expired");
    else setServerError(true);
  }

  if (phase === "success") {
    return (
      <div className="card" role="status" aria-label={t("en", "staff.accept.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)", color: "var(--color-success)" }}>
          {t("en", "staff.accept.success.title")}
        </h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "staff.accept.success.title")}
        </p>
        <p>{t("en", "staff.accept.success.body")}</p>
        <Link href="/login" className="btn-primary" style={{ width: "100%" }}>
          {t("en", "staff.accept.success.login")}
        </Link>
      </div>
    );
  }

  if (phase === "expired") {
    return (
      <div className="card" role="alert" aria-label={t("en", "staff.accept.expired.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "staff.accept.expired.title")}</h1>
        <p>{t("en", "staff.accept.expired.body")}</p>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "staff.accept.expired.body")}
        </p>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "staff.accept.region")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "staff.accept.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "staff.accept.title")}
      </p>
      <p>{t("en", "staff.accept.subtitle")}</p>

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
          {t("en", "staff.accept.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <PasswordField
          id={ids.password}
          name="password"
          labelKey="staff.accept.password.label"
          hintKey="staff.accept.password.hint"
          value={values.password}
          errorKey={errors.password}
          show={showPassword}
          onToggleShow={() => setShowPassword((v) => !v)}
          onChange={(v) => setValues((s) => ({ ...s, password: v }))}
        />
        <PasswordField
          id={ids.confirm}
          name="confirm"
          labelKey="staff.accept.confirm.label"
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
          {submitting ? t("en", "staff.accept.submitting") : t("en", "staff.accept.submit")}
        </button>
      </form>
    </div>
  );
}

/** A labelled password field with an optional show/hide toggle (mirrors the auth shell). */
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
