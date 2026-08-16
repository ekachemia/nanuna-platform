"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { forwardRef, useId, useRef, useState } from "react";
import { type MessageKey } from "../../../lib/i18n";
import { useT } from "../../../lib/i18n/locale-context";
import {
  apiBase,
  submitLogin,
  validateLogin,
  type LoginFieldErrors,
} from "../../../lib/identity/login";
import { resendVerification } from "../../../lib/identity/signup";
import { RETURN_TO_PARAM, sanitizeReturnTo } from "../../../lib/auth/return-to";
import { createClient } from "../../../lib/supabase/client";
import { Spinner, useSlowPending } from "../../../components/pending";

/**
 * Mother login form (us_mother_login, Flat Screens: Login form + the three
 * inline notices — Login error, Account-locked, Verify-email-first). Client
 * component: inline empty-field validation, binds to POST /v1/identity/login, and
 * renders the discriminated server outcome as an inline alert ABOVE the form so
 * the mother can retry without navigating (ux.md Decisions: inline notices, not
 * separate routes):
 *   authenticated      -> navigate to the (sanitized) return path or /app (AC-1)
 *   invalid_credentials-> generic "invalid email or password" (AC-3 — same for
 *                         wrong-password AND unknown-email; no enumeration oracle)
 *   email_unverified   -> verify-first notice + resend affordance (AC-2)
 *   locked             -> account-locked notice, submit disabled (AC-4 / EDGE-3)
 *   error              -> transport/server fault (distinct from bad credentials)
 *
 * The heading "Log in" lives here (level-1) so it stays inside the card; the page
 * shell supplies the expired banner + hidden returnTo field (us_role_access_control).
 * All copy via i18n (ka+en); tokens only; a11y: real labels, password show/hide
 * toggle with aria-pressed, role="alert" notices that receive focus, aria-busy.
 */

type Notice =
  | { kind: "none" }
  | { kind: "invalid_credentials" }
  | { kind: "locked" }
  | { kind: "email_unverified" }
  | { kind: "error" };

export function LoginForm() {
  const t = useT();
  const params = useSearchParams();
  // Re-sanitize defense-in-depth: the post-login destination must be a safe
  // internal path; an unsafe param falls back to the mother's home (/app).
  const returnTo = sanitizeReturnTo(params.get(RETURN_TO_PARAM));
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState<LoginFieldErrors>({});
  const [notice, setNotice] = useState<Notice>({ kind: "none" });
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // The API sleeps when idle; a long wait needs an explanation, not silence.
  const slow = useSlowPending(submitting);
  const noticeRef = useRef<HTMLDivElement>(null);

  const ids = { email: useId(), password: useId() };
  const locked = notice.kind === "locked";

  function focusNotice() {
    // Defer to after render so the alert exists, then move focus for SR users.
    requestAnimationFrame(() => noticeRef.current?.focus());
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setNotice({ kind: "none" });
    const found = validateLogin(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    const out = await submitLogin(
      { email: values.email, password: values.password },
      { fetch, apiBase: apiBase() },
    );
    setSubmitting(false);

    if (out.status === "authenticated") {
      // Persist the session in the browser Supabase client (cookie storage) so
      // every subsequent guarded API call can attach its Authorization: Bearer
      // token (authz-fetch) and the session auto-refreshes. Without this the
      // mother is navigated in but every API call 401s ("session expired").
      try {
        await createClient().auth.setSession({
          access_token: out.session.accessToken,
          refresh_token: out.session.refreshToken,
        });
      } catch {
        // Non-fatal: on failure the guarded route re-checks and sends the mother
        // back to /login rather than render a half-broken screen.
      }
      window.location.assign(returnTo ?? "/app");
      return;
    }
    // Clear the password on any non-success so a retry starts fresh (ux.md).
    setValues((s) => ({ ...s, password: "" }));
    if (out.status === "invalid_credentials") setNotice({ kind: "invalid_credentials" });
    else if (out.status === "locked") setNotice({ kind: "locked" });
    else if (out.status === "email_unverified") setNotice({ kind: "email_unverified" });
    else setNotice({ kind: "error" });
    focusNotice();
  }

  return (
    <div className="card">
      <h1>{t("login.title")}</h1>
      <p className="auth-subhead">{t("login.subtitle")}</p>

      {notice.kind === "email_unverified" ? (
        <VerifyFirstNotice ref={noticeRef} email={values.email} />
      ) : notice.kind !== "none" ? (
        <AlertNotice
          ref={noticeRef}
          messageKey={
            notice.kind === "locked"
              ? "login.locked.message"
              : notice.kind === "error"
                ? "login.error.server"
                : "login.error.invalidCredentials"
          }
          tone={notice.kind === "locked" ? "warning" : "error"}
        >
          {notice.kind === "locked" && (
            <p style={{ margin: "var(--space-8) 0 0" }}>
              <Link href="/forgot">{t("login.locked.forgot")}</Link>
            </p>
          )}
        </AlertNotice>
      ) : null}

      <form onSubmit={onSubmit} noValidate>
        {/* Preserve the sanitized return destination (us_role_access_control):
            mirrors the value used for client-side post-login routing. */}
        {returnTo && <input type="hidden" name={RETURN_TO_PARAM} value={returnTo} />}
        <div className="field">
          <label htmlFor={ids.email}>{t("login.email.label")}</label>
          <input
            id={ids.email}
            name="email"
            type="email"
            autoComplete="username"
            value={values.email}
            onChange={(e) => setValues((s) => ({ ...s, email: e.target.value }))}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? `${ids.email}-err` : undefined}
          />
          {errors.email && (
            <span id={`${ids.email}-err`} role="alert" className="field-error">
              {t(errors.email)}
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor={ids.password}>{t("login.password.label")}</label>
          <div style={{ display: "flex", gap: "var(--space-8)" }}>
            <input
              id={ids.password}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={values.password}
              onChange={(e) => setValues((s) => ({ ...s, password: e.target.value }))}
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? `${ids.password}-err` : undefined}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn-secondary"
              aria-pressed={showPassword}
              aria-label={
                showPassword ? t("login.password.hide") : t("login.password.show")
              }
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? t("login.password.hide") : t("login.password.show")}
            </button>
          </div>
          {errors.password && (
            <span id={`${ids.password}-err`} role="alert" className="field-error">
              {t(errors.password)}
            </span>
          )}
        </div>

        <button
          type="submit"
          className="btn-primary"
          style={{ width: "100%" }}
          disabled={submitting || locked}
          aria-busy={submitting}
        >
          {submitting && <Spinner />}
          {submitting ? t("login.submitting") : t("login.submit")}
        </button>
        {/* Only after a few seconds — a fast sign-in never shows this, so the
            message keeps its meaning when it does appear. */}
        {slow && (
          <p className="pending-hint" role="status">
            {t("auth.slowHint")}
          </p>
        )}
      </form>

      <p style={{ marginTop: "var(--space-24)", marginBottom: 0 }}>
        <Link href="/forgot">{t("login.forgot")}</Link>
      </p>
      <p style={{ marginBottom: 0 }}>
        {t("login.noAccount")} <Link href="/signup">{t("login.signup")}</Link>
      </p>
    </div>
  );
}

/** An inline, focusable alert banner (role="alert") rendered above the form. */
const AlertNotice = forwardRef<
  HTMLDivElement,
  { messageKey: MessageKey; tone: "error" | "warning"; children?: React.ReactNode }
>(function AlertNotice({ messageKey, tone, children }, ref) {
  const t = useT();
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      style={{
        padding: "var(--space-12) var(--space-16)",
        borderRadius: "var(--radius-md)",
        backgroundColor: tone === "warning" ? "var(--pill-pending-bg)" : "var(--pill-error-bg)",
        color: tone === "warning" ? "var(--color-warning)" : "var(--color-error)",
        margin: "0 0 var(--space-16)",
      }}
    >
      <p style={{ margin: 0, color: "inherit" }}>{t(messageKey)}</p>
      {children}
    </div>
  );
});

/** Verify-email-first notice (AC-2) with a resend affordance. */
const VerifyFirstNotice = forwardRef<HTMLDivElement, { email: string }>(
  function VerifyFirstNotice({ email }, ref) {
    const t = useT();
    const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

    async function onResend() {
      setState("sending");
      const out = await resendVerification(email, { fetch, apiBase: apiBase() });
      setState(out.status === "verification_sent" ? "sent" : "error");
    }

    return (
      <div
        ref={ref}
        role="alert"
        tabIndex={-1}
        style={{
          padding: "var(--space-12) var(--space-16)",
          borderRadius: "var(--radius-md)",
          backgroundColor: "var(--pill-pending-bg)",
          color: "var(--color-warning)",
          margin: "0 0 var(--space-16)",
        }}
      >
        <p style={{ margin: "0 0 var(--space-12)", color: "inherit" }}>
          {t("login.unverified.message")}
        </p>
        <button
          type="button"
          className="btn-secondary"
          onClick={onResend}
          disabled={state === "sending"}
          aria-busy={state === "sending"}
        >
          {state === "sending"
            ? t("login.unverified.sending")
            : t("login.unverified.resend")}
        </button>
        {state === "sent" && (
          <p role="status" style={{ margin: "var(--space-12) 0 0", color: "var(--color-success)" }}>
            {t("login.unverified.sent")}
          </p>
        )}
        {state === "error" && (
          <p style={{ margin: "var(--space-12) 0 0", color: "var(--color-error)" }}>
            {t("login.unverified.resendError")}
          </p>
        )}
      </div>
    );
  },
);
