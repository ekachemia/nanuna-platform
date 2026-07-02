"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../../../../../lib/i18n";
import {
  apiBase,
  listProviders,
  submitUpdateProvider,
  toProviderPayload,
  validateProviderForm,
  type Provider,
  type ProviderFieldErrors,
  type ProviderFormValues,
} from "../../../../../../../lib/scheduling/resources";
import { ProviderFormFields } from "../../../provider-form-fields";

/**
 * Edit-provider form — us_providers_rooms AC-3. reception_admin/admin updates a
 * provider's name / category; PATCH /v1/scheduling/providers/:id (through authzFetch —
 * a non-operator is redirected to /403).
 *
 * The backend exposes no GET-by-id, so the form seeds from the list (status=all) and
 * finds the row — the available read contract (mirrors the services edit form).
 *
 * Reachable states: loading, not-found, error+retry, editable form (inline validation +
 * transport error), updated confirmation. All copy via i18n (ka+en); tokens only.
 */

type Phase =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "error" }
  | { kind: "form"; provider: Provider }
  | { kind: "updated" };

function toFormValues(p: Provider): ProviderFormValues {
  return { name: p.name, category: p.category };
}

export function EditProviderForm({ providerId }: { providerId: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [values, setValues] = useState<ProviderFormValues>({ name: "", category: "" });
  const [errors, setErrors] = useState<ProviderFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ids = { name: useId(), category: useId() };

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/console/catalog/resources/providers/${providerId}/edit`,
  };

  const load = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const out = await listProviders({ status: "all" }, { apiBase: apiBase(), fetch, authz });
      if (out.status !== "ok") {
        setPhase({ kind: "error" });
        return;
      }
      const provider = out.providers.find((p) => p.id === providerId);
      if (!provider) {
        setPhase({ kind: "not_found" });
        return;
      }
      setValues(toFormValues(provider));
      setPhase({ kind: "form", provider });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setPhase({ kind: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateProviderForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      const out = await submitUpdateProvider(
        { id: providerId, payload: toProviderPayload(values) },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "updated") setPhase({ kind: "updated" });
      else if (out.status === "not_found") setPhase({ kind: "not_found" });
      else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
      setServerError(true);
    }
    setSubmitting(false);
  }

  if (phase.kind === "loading") {
    return (
      <p role="status" style={{ color: "var(--color-muted)" }}>
        {t("en", "resources.provider.edit.loading")}
      </p>
    );
  }

  if (phase.kind === "not_found") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)" }}>{t("en", "resources.provider.edit.notFound")}</p>
        <Link href="/console/catalog/resources" className="btn-secondary">
          {t("en", "resources.form.back")}
        </Link>
      </div>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)", margin: "0 0 var(--space-12)" }}>
          {t("en", "resources.providers.error")}
        </p>
        <button type="button" className="btn-secondary" onClick={() => void load()}>
          {t("en", "resources.providers.retry")}
        </button>
      </div>
    );
  }

  if (phase.kind === "updated") {
    return (
      <div className="card" role="status" aria-label={t("en", "resources.provider.edit.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>
          {t("en", "resources.provider.edit.success.title")}
        </h1>
        <Link href="/console/catalog/resources" className="btn-primary">
          {t("en", "resources.provider.edit.success.backToList")}
        </Link>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "resources.provider.edit.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "resources.provider.edit.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "resources.provider.edit.title")}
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
              ? t("en", "resources.provider.edit.submitting")
              : t("en", "resources.provider.edit.submit")}
          </button>
          <Link href="/console/catalog/resources" className="btn-secondary">
            {t("en", "resources.form.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
