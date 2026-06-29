"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../../../../lib/i18n";
import {
  apiBase,
  listServices,
  submitUpdateService,
  tetriToGel,
  toServicePayload,
  validateServiceForm,
  type Service,
  type ServiceFieldErrors,
  type ServiceFormValues,
} from "../../../../../../lib/scheduling/services";
import { ServiceFormFields } from "../../service-form-fields";

/**
 * Edit-service form — us_service_catalog AC-2 / EDGE-4. reception_admin/admin updates
 * a service's name / category / duration hint / price; PATCH /v1/scheduling/services/:id
 * (through authzFetch — a non-operator is redirected to /403). The price is shown +
 * edited in GEL and converted to tetri by the lib on submit (the money seam, §M+1).
 *
 * The backend exposes no GET-by-id, so the form seeds from the list (status=all) and
 * finds the row — the available read contract. EDGE-4/D-2: an informational note tells
 * the operator the edit does NOT re-price existing bookings (never blocked).
 *
 * Reachable states: loading, not-found, the editable form (inline validation +
 * transport error), and an updated confirmation. All copy via i18n (ka+en); tokens
 * only; a11y as the create form.
 */

type Phase =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "error" }
  | { kind: "form"; service: Service }
  | { kind: "updated" };

function toFormValues(s: Service): ServiceFormValues {
  return {
    name: s.name,
    category: s.category,
    defaultDurationMin: String(s.defaultDurationMin),
    // Seed the GEL input from tetri (÷100); trim a trailing ".00" for a clean field.
    priceGel: String(tetriToGel(s.priceGel)),
  };
}

export function EditServiceForm({ serviceId }: { serviceId: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [values, setValues] = useState<ServiceFormValues>({
    name: "",
    category: "",
    defaultDurationMin: "",
    priceGel: "",
  });
  const [errors, setErrors] = useState<ServiceFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ids = { name: useId(), category: useId(), duration: useId(), price: useId() };

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/console/catalog/services/${serviceId}/edit`,
  };

  const load = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const out = await listServices({ status: "all" }, { apiBase: apiBase(), fetch, authz });
      if (out.status !== "ok") {
        setPhase({ kind: "error" });
        return;
      }
      const service = out.services.find((s) => s.id === serviceId);
      if (!service) {
        setPhase({ kind: "not_found" });
        return;
      }
      setValues(toFormValues(service));
      setPhase({ kind: "form", service });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setPhase({ kind: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateServiceForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      const out = await submitUpdateService(
        { id: serviceId, payload: toServicePayload(values) },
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
        {t("en", "catalog.edit.loading")}
      </p>
    );
  }

  if (phase.kind === "not_found") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)" }}>{t("en", "catalog.edit.notFound")}</p>
        <Link href="/console/catalog/services" className="btn-secondary">
          {t("en", "catalog.form.back")}
        </Link>
      </div>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)", margin: "0 0 var(--space-12)" }}>
          {t("en", "catalog.list.error")}
        </p>
        <button type="button" className="btn-secondary" onClick={() => void load()}>
          {t("en", "catalog.list.retry")}
        </button>
      </div>
    );
  }

  if (phase.kind === "updated") {
    return (
      <div className="card" role="status" aria-label={t("en", "catalog.edit.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "catalog.edit.success.title")}</h1>
        <Link href="/console/catalog/services" className="btn-primary">
          {t("en", "catalog.edit.success.backToList")}
        </Link>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "catalog.edit.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "catalog.edit.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "catalog.edit.title")}
      </p>
      <p>{t("en", "catalog.edit.subtitle")}</p>

      {/* EDGE-4 / D-2: informational note — never blocks the edit. */}
      <p role="note" style={{ color: "var(--color-muted)", margin: "0 0 var(--space-16)" }}>
        {t("en", "catalog.edit.noRepricing")}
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
          {t("en", "catalog.form.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <ServiceFormFields values={values} errors={errors} ids={ids} onChange={setValues} />
        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting ? t("en", "catalog.edit.submitting") : t("en", "catalog.edit.submit")}
          </button>
          <Link href="/console/catalog/services" className="btn-secondary">
            {t("en", "catalog.form.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
