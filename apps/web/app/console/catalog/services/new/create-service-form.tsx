"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../../../lib/i18n";
import {
  apiBase,
  submitCreateService,
  toServicePayload,
  validateServiceForm,
  type ServiceFieldErrors,
  type ServiceFormValues,
} from "../../../../../lib/scheduling/services";
import { ServiceFormFields } from "../service-form-fields";

/**
 * Create-service form + confirmation — us_service_catalog AC-1 / EDGE-1 / EDGE-2.
 * reception_admin/admin enters name + category + duration hint + VAT-inclusive GEL
 * price, then POST /v1/scheduling/services (through authzFetch — a non-operator is
 * redirected to /403) creates the service with active = true. The price is entered
 * in GEL and converted to tetri by the lib (the single money seam, §M+1).
 *
 * Reachable states: form (with inline validation), created confirmation, and a
 * transport-error message (form stays editable). All copy via i18n (ka+en); tokens
 * only; a11y: labels, aria-invalid + describedby.
 */

const EMPTY: ServiceFormValues = { name: "", category: "", defaultDurationMin: "", priceGel: "" };

type Phase = "form" | "created";

export function CreateServiceForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("form");
  const [values, setValues] = useState<ServiceFormValues>(EMPTY);
  const [errors, setErrors] = useState<ServiceFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ids = { name: useId(), category: useId(), duration: useId(), price: useId() };

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/catalog/services/new",
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateServiceForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      const out = await submitCreateService(toServicePayload(values), {
        apiBase: apiBase(),
        fetch,
        authz,
      });
      if (out.status === "created") setPhase("created");
      else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return; // redirected; stop
      setServerError(true);
    }
    setSubmitting(false);
  }

  function reset() {
    setValues(EMPTY);
    setErrors({});
    setServerError(false);
    setPhase("form");
  }

  if (phase === "created") {
    return (
      <div className="card" role="status" aria-label={t("en", "catalog.create.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "catalog.create.success.title")}</h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "catalog.create.success.title")}
        </p>
        <p>{t("en", "catalog.create.success.body")}</p>
        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-16)" }}>
          <Link href="/console/catalog/services" className="btn-primary">
            {t("en", "catalog.create.success.backToList")}
          </Link>
          <button type="button" className="btn-secondary" onClick={reset}>
            {t("en", "catalog.create.success.another")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "catalog.create.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "catalog.create.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "catalog.create.title")}
      </p>
      <p>{t("en", "catalog.create.subtitle")}</p>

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
          {t("en", "catalog.form.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <ServiceFormFields values={values} errors={errors} ids={ids} onChange={setValues} />
        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting ? t("en", "catalog.create.submitting") : t("en", "catalog.create.submit")}
          </button>
          <Link href="/console/catalog/services" className="btn-secondary">
            {t("en", "catalog.form.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
