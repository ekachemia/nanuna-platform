"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../../lib/i18n";
import {
  apiBase,
  OPERATOR_ROLES,
  submitCreateStaff,
  validateCreateStaff,
  type CreateStaffFieldErrors,
  type OperatorRole,
} from "../../../../lib/identity/staff";

/**
 * Create-staff form + Invite-sent confirmation — us_staff_accounts AC-1 / EDGE-1.
 * Admin enters an email and picks a role, then POST /v1/identity/staff (through
 * authzFetch — a non-admin is redirected to /403, AC-3) provisions the account and
 * emails the invite. The admin never types a password (D-2).
 *
 * The role selector offers ONLY operator roles (reception_admin / nanuna) — never
 * mother/admin (EDGE-2). EDGE-1 (email already in use) surfaces an inline message.
 *
 * Reachable states: form (with inline validation + email_in_use), invite-sent
 * confirmation, and a transport-error message (form stays editable). All copy via
 * i18n (ka+en); tokens only; a11y: real labels, aria-invalid + describedby.
 */

type Phase = "form" | "sent";

export function CreateStaffForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("form");
  const [values, setValues] = useState<{ email: string; role: OperatorRole | "" }>({
    email: "",
    role: "",
  });
  const [errors, setErrors] = useState<CreateStaffFieldErrors>({});
  const [emailInUse, setEmailInUse] = useState(false);
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ids = { email: useId(), role: useId() };

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/staff/new",
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    setEmailInUse(false);
    const found = validateCreateStaff(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      const out = await submitCreateStaff(
        { email: values.email, role: values.role as OperatorRole },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "invited") setPhase("sent");
      else if (out.status === "email_in_use") setEmailInUse(true);
      else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return; // redirected; stop
      setServerError(true);
    }
    setSubmitting(false);
  }

  function reset() {
    setValues({ email: "", role: "" });
    setErrors({});
    setEmailInUse(false);
    setServerError(false);
    setPhase("form");
  }

  if (phase === "sent") {
    return (
      <div className="card" role="status" aria-label={t("en", "staff.create.sent.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "staff.create.sent.title")}</h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "staff.create.sent.title")}
        </p>
        <p>{t("en", "staff.create.sent.body")}</p>
        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-16)" }}>
          <Link href="/console/staff" className="btn-primary">
            {t("en", "staff.create.sent.backToList")}
          </Link>
          <button type="button" className="btn-secondary" onClick={reset}>
            {t("en", "staff.create.sent.another")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "staff.create.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "staff.create.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "staff.create.title")}
      </p>
      <p>{t("en", "staff.create.subtitle")}</p>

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
          {t("en", "staff.create.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={ids.email}>{t("en", "staff.create.email.label")}</label>
          <input
            id={ids.email}
            name="email"
            type="email"
            autoComplete="email"
            value={values.email}
            onChange={(e) => setValues((s) => ({ ...s, email: e.target.value }))}
            aria-invalid={errors.email || emailInUse ? true : undefined}
            aria-describedby={
              [errors.email ? `${ids.email}-err` : null, emailInUse ? `${ids.email}-inuse` : null]
                .filter(Boolean)
                .join(" ") || undefined
            }
          />
          {errors.email && (
            <span id={`${ids.email}-err`} role="alert" className="field-error">
              {t("en", errors.email)}
            </span>
          )}
          {emailInUse && (
            <span id={`${ids.email}-inuse`} role="alert" className="field-error">
              {t("en", "staff.create.error.emailInUse")}
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor={ids.role}>{t("en", "staff.create.role.label")}</label>
          <select
            id={ids.role}
            name="role"
            value={values.role}
            onChange={(e) =>
              setValues((s) => ({ ...s, role: e.target.value as OperatorRole | "" }))
            }
            aria-invalid={errors.role ? true : undefined}
            aria-describedby={errors.role ? `${ids.role}-err` : undefined}
            style={{
              padding: "var(--space-12)",
              borderRadius: "var(--radius-sm)",
              border: "1.5px solid var(--color-border)",
              fontFamily: "var(--font-body)",
              backgroundColor: "var(--color-surface)",
              color: "var(--color-ink)",
            }}
          >
            {/* Placeholder + ONLY the two operator roles — never mother/admin (EDGE-2). */}
            <option value="">—</option>
            {OPERATOR_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(
                  "en",
                  r === "reception_admin" ? "staff.role.reception_admin" : "staff.role.nanuna",
                )}
              </option>
            ))}
          </select>
          {errors.role && (
            <span id={`${ids.role}-err`} role="alert" className="field-error">
              {t("en", errors.role)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting ? t("en", "staff.create.submitting") : t("en", "staff.create.submit")}
          </button>
          <Link href="/console/staff" className="btn-secondary">
            {t("en", "staff.create.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
