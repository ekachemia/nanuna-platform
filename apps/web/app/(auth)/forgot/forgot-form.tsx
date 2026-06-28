"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { DEFAULT_LOCALE, t } from "../../../lib/i18n";
import {
  apiBase,
  normalizeEmail,
  requestPasswordReset,
} from "../../../lib/identity/login";

/**
 * Forgot-password request (us_mother_login, AC-5 / EDGE-1). Binds to
 * POST /v1/identity/forgot-password. On submit it ALWAYS advances to the neutral
 * "reset-link-sent" confirmation regardless of whether the email exists — the
 * server is the anti-enumeration boundary and the UI never branches its copy on
 * account existence (ux.md Decisions). A transport fault keeps the form editable
 * with an inline error (distinct from the neutral success).
 *
 * All copy via i18n (ka+en); tokens only; a11y: real label, aria-invalid +
 * describedby on the errored field, role="status" confirmation panel.
 */

type Phase = "form" | "sent";

export function ForgotForm() {
  const [phase, setPhase] = useState<Phase>("form");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<
    "forgot.error.emailRequired" | "forgot.error.emailInvalid" | null
  >(null);
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const emailId = useId();

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const normalized = normalizeEmail(email);
    if (normalized.length === 0) {
      setEmailError("forgot.error.emailRequired");
      return;
    }
    if (!EMAIL_RE.test(normalized)) {
      setEmailError("forgot.error.emailInvalid");
      return;
    }
    setEmailError(null);

    setSubmitting(true);
    const out = await requestPasswordReset(email, { fetch, apiBase: apiBase() });
    setSubmitting(false);

    // EDGE-1: neutral success for ANY email. Only a transport fault keeps the form.
    if (out.status === "reset_email_sent") setPhase("sent");
    else setServerError(true);
  }

  if (phase === "sent") {
    return (
      <div className="card" role="status" aria-label={t("en", "forgot.sent.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "forgot.sent.title")}</h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "forgot.sent.title")}
        </p>
        <p>{t("en", "forgot.sent.body")}</p>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "forgot.sent.body")}
        </p>
        <p style={{ marginBottom: 0 }}>
          <Link href="/forgot" onClick={() => setPhase("form")}>
            {t("en", "forgot.sent.retry")}
          </Link>
        </p>
        <p style={{ marginBottom: 0 }}>
          <Link href="/login">{t("en", "forgot.backToLogin")}</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card">
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "forgot.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "forgot.title")}
      </p>
      <p>{t("en", "forgot.subtitle")}</p>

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
          {t("en", "forgot.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={emailId}>{t("en", "forgot.email.label")}</label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? `${emailId}-err` : undefined}
          />
          {emailError && (
            <span id={`${emailId}-err`} role="alert" className="field-error">
              {t("en", emailError)}
            </span>
          )}
        </div>
        <button
          type="submit"
          className="btn-primary"
          style={{ width: "100%" }}
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? t("en", "forgot.submitting") : t("en", "forgot.submit")}
        </button>
      </form>

      <p style={{ marginTop: "var(--space-24)", marginBottom: 0 }}>
        <Link href="/login">{t("en", "forgot.backToLogin")}</Link>
      </p>
    </div>
  );
}
