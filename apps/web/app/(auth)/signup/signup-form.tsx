"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { type MessageKey } from "../../../lib/i18n";
import { useT } from "../../../lib/i18n/locale-context";
import { Spinner, useSlowPending } from "../../../components/pending";
import {
  apiBase,
  resendVerification,
  submitSignup,
  validateSignup,
  type SignupFieldErrors,
} from "../../../lib/identity/signup";

/**
 * Mother signup form (us_mother_signup, Flat Screens: Signup form +
 * Email-already-registered notice + Check-your-email). Client component: inline
 * validation (AC-1 / D-4 / EDGE-5), binds to POST /v1/identity/signup, and
 * branches the result into the three reachable post-submit states:
 *   verification_sent  -> check-your-email panel (with resend, AC-5)
 *   already_registered -> explicit "already registered" notice (D-2 / AC-4)
 *   error              -> inline server-error message (form stays editable)
 *
 * All copy is bilingual via the i18n catalog (FE i18n gate). Tokens only — no raw
 * hex / literal fonts (the .card/.field/.btn-primary utilities carry the design
 * system). a11y: real labels, aria-invalid + aria-describedby on errored fields,
 * a focusable role="alert" for the server error.
 */

type Phase = "form" | "verification_sent" | "already_registered";

/** Bilingual line — English then Georgian, matching the existing auth shell. */
function Bi({ k, className }: { k: MessageKey; className?: string }) {
  const t = useT();
  return <span className={className}>{t(k)}</span>;
}

export function SignupForm() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("form");
  const [values, setValues] = useState({ email: "", password: "", confirm: "" });
  const [errors, setErrors] = useState<SignupFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // The API sleeps when idle; a long wait needs an explanation, not silence.
  const slow = useSlowPending(submitting);

  const ids = {
    email: useId(),
    password: useId(),
    confirm: useId(),
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateSignup(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    const out = await submitSignup(
      { email: values.email, password: values.password },
      { fetch, apiBase: apiBase() },
    );
    setSubmitting(false);

    if (out.status === "verification_sent") setPhase("verification_sent");
    else if (out.status === "already_registered") setPhase("already_registered");
    else setServerError(true);
  }

  if (phase === "verification_sent") {
    return <CheckYourEmail email={values.email} />;
  }

  if (phase === "already_registered") {
    return (
      <div className="card" role="region" aria-label={t("signup.exists.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>
          <Bi k="signup.exists.title" />
        </h1>
        <p>
          <Bi k="signup.exists.body" />
        </p>
        <Link href="/login" className="btn-primary" style={{ width: "100%" }}>
          {t("signup.exists.login")}
        </Link>
      </div>
    );
  }

  return (
    <div className="card">
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("signup.title")}</h1>
      <p>{t("signup.subtitle")}</p>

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
          {t("signup.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <Field
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          labelKey="signup.email.label"
          value={values.email}
          errorKey={errors.email}
          onChange={(v) => setValues((s) => ({ ...s, email: v }))}
        />
        <Field
          id={ids.password}
          name="password"
          type="password"
          autoComplete="new-password"
          labelKey="signup.password.label"
          hintKey="signup.password.hint"
          value={values.password}
          errorKey={errors.password}
          onChange={(v) => setValues((s) => ({ ...s, password: v }))}
        />
        <Field
          id={ids.confirm}
          name="confirm"
          type="password"
          autoComplete="new-password"
          labelKey="signup.confirm.label"
          value={values.confirm}
          errorKey={errors.confirm}
          onChange={(v) => setValues((s) => ({ ...s, confirm: v }))}
        />
        <button
          type="submit"
          className="btn-primary"
          style={{ width: "100%" }}
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting && <Spinner />}
          {submitting ? t("signup.submitting") : t("signup.submit")}
        </button>
        {/* Only after a few seconds — a fast signup never shows this. */}
        {slow && (
          <p className="pending-hint" role="status">
            {t("auth.slowHint")}
          </p>
        )}
      </form>

      <p style={{ marginTop: "var(--space-24)", marginBottom: 0 }}>
        {t("signup.haveAccount")}{" "}
        <Link href="/login">{t("signup.login")}</Link>
      </p>
    </div>
  );
}

/** A labelled, validated text field. Error wired via aria-invalid + describedby. */
function Field(props: {
  id: string;
  name: string;
  type: string;
  autoComplete: string;
  labelKey: MessageKey;
  hintKey?: MessageKey;
  value: string;
  errorKey?: MessageKey;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const errId = `${props.id}-err`;
  const hintId = `${props.id}-hint`;
  const describedBy =
    [props.hintKey ? hintId : null, props.errorKey ? errId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="field">
      <label htmlFor={props.id}>{t(props.labelKey)}</label>
      <input
        id={props.id}
        name={props.name}
        type={props.type}
        autoComplete={props.autoComplete}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={props.errorKey ? true : undefined}
        aria-describedby={describedBy}
      />
      {props.hintKey && (
        <span id={hintId} className="field-hint">
          {t(props.hintKey)}
        </span>
      )}
      {props.errorKey && (
        <span id={errId} role="alert" className="field-error">
          {t(props.errorKey)}
        </span>
      )}
    </div>
  );
}

/**
 * Check-your-email confirmation (success state) with the resend affordance (AC-5).
 * Resend posts to /v1/identity/verify/resend and surfaces a neutral sent/error
 * status (role="status") without revealing account existence.
 */
function CheckYourEmail({ email }: { email: string }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function onResend() {
    setState("sending");
    const out = await resendVerification(email, { fetch, apiBase: apiBase() });
    setState(out.status === "verification_sent" ? "sent" : "error");
  }

  return (
    <div className="card" role="region" aria-label={t("checkEmail.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("checkEmail.title")}</h1>
      <p>{t("checkEmail.body")}</p>

      <p style={{ marginBottom: "var(--space-8)" }}>{t("checkEmail.resend.prompt")}</p>
      <button
        type="button"
        className="btn-secondary"
        onClick={onResend}
        disabled={state === "sending"}
        aria-busy={state === "sending"}
      >
        {state === "sending"
          ? t("checkEmail.resend.sending")
          : t("checkEmail.resend.action")}
      </button>

      {state === "sent" && (
        <p role="status" style={{ marginTop: "var(--space-16)", color: "var(--color-success)" }}>
          {t("checkEmail.resend.sent")}
        </p>
      )}
      {state === "error" && (
        <p role="alert" style={{ marginTop: "var(--space-16)", color: "var(--color-error)" }}>
          {t("checkEmail.resend.error")}
        </p>
      )}
    </div>
  );
}
