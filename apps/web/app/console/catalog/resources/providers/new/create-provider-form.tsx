"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../../../../lib/i18n";
import {
  apiBase,
  submitCreateProvider,
  toProviderPayload,
  validateProviderForm,
  type ProviderFieldErrors,
  type ProviderFormValues,
} from "../../../../../../lib/scheduling/resources";
import { ProviderFormFields } from "../../provider-form-fields";

/**
 * Create-provider form + confirmation — us_providers_rooms AC-1 / EDGE-2 / EDGE-4.
 * reception_admin/admin enters name + category, then POST /v1/scheduling/providers
 * (through authzFetch — a non-operator is redirected to /403) creates the provider with
 * active = true. Duplicate display names are allowed (EDGE-3 — no client uniqueness check).
 *
 * Reachable states: form (with inline validation), created confirmation, transport-error
 * (form stays editable). All copy via i18n (ka+en); tokens only; a11y: labels,
 * aria-invalid + describedby.
 */

const EMPTY: ProviderFormValues = { name: "", category: "" };

type Phase = "form" | "created";

export function CreateProviderForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("form");
  const [values, setValues] = useState<ProviderFormValues>(EMPTY);
  const [errors, setErrors] = useState<ProviderFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ids = { name: useId(), category: useId() };

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/catalog/resources/providers/new",
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateProviderForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      const out = await submitCreateProvider(toProviderPayload(values), {
        apiBase: apiBase(),
        fetch,
        authz,
      });
      if (out.status === "created") setPhase("created");
      else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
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
      <div className="card" role="status" aria-label={t("en", "resources.provider.create.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>
          {t("en", "resources.provider.create.success.title")}
        </h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "resources.provider.create.success.title")}
        </p>
        <p>{t("en", "resources.provider.create.success.body")}</p>
        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-16)" }}>
          <Link href="/console/catalog/resources" className="btn-primary">
            {t("en", "resources.provider.create.success.backToList")}
          </Link>
          <button type="button" className="btn-secondary" onClick={reset}>
            {t("en", "resources.provider.create.success.another")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "resources.provider.create.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "resources.provider.create.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "resources.provider.create.title")}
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
          {t("en", "resources.form.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <ProviderFormFields values={values} errors={errors} ids={ids} onChange={setValues} />
        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting
              ? t("en", "resources.provider.create.submitting")
              : t("en", "resources.provider.create.submit")}
          </button>
          <Link href="/console/catalog/resources" className="btn-secondary">
            {t("en", "resources.form.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
