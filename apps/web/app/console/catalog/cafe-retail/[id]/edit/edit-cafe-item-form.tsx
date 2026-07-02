"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t } from "../../../../../../lib/i18n";
import {
  apiBase,
  listCatalogItems,
  parseGelToTetri,
  submitUpdateCatalogItem,
  tetriToGel,
  validateCatalogItemForm,
  type CatalogItem,
  type CatalogItemFieldErrors,
  type CatalogItemFormValues,
} from "../../../../../../lib/billing/catalog-items";
import { CafeFormFields } from "../../cafe-form-fields";

/**
 * Edit café/retail item form — us_cafe_retail_catalog AC-2 / EDGE-3. reception_admin/
 * admin updates an item's name / price; PATCH /v1/billing/catalog-items/:id (through
 * authzFetch — a non-operator is redirected to /403). The price is shown + edited in GEL
 * and converted to tetri by the lib on submit (the money seam, §M+1). Kind is fixed on
 * edit (the backend PATCH accepts only name/price); the field is shown disabled.
 *
 * The backend exposes no GET-by-id, so the form seeds from the list (filter=all) and
 * finds the row — the available read contract. EDGE-3/D-3: an informational note tells
 * the operator the new price applies to FUTURE charges only; already-posted charges keep
 * their original amount (never blocked).
 *
 * Reachable states: loading, not-found, the editable form (inline validation +
 * transport error), and an updated confirmation. All copy via i18n (ka+en); tokens
 * only; a11y as the create form.
 */

type Phase =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "error" }
  | { kind: "form"; item: CatalogItem }
  | { kind: "updated" };

function toFormValues(item: CatalogItem): CatalogItemFormValues {
  return {
    kind: item.kind,
    name: item.name,
    // Seed the GEL input from tetri (÷100).
    priceGel: String(tetriToGel(item.priceGel)),
  };
}

export function EditCafeItemForm({ itemId }: { itemId: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [values, setValues] = useState<CatalogItemFormValues>({ kind: "", name: "", priceGel: "" });
  const [errors, setErrors] = useState<CatalogItemFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ids = { kind: useId(), name: useId(), price: useId() };

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/console/catalog/cafe-retail/${itemId}/edit`,
  };

  const load = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const out = await listCatalogItems({ filter: "all" }, { apiBase: apiBase(), fetch, authz });
      if (out.status !== "ok") {
        setPhase({ kind: "error" });
        return;
      }
      const item = out.items.find((i) => i.id === itemId);
      if (!item) {
        setPhase({ kind: "not_found" });
        return;
      }
      setValues(toFormValues(item));
      setPhase({ kind: "form", item });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setPhase({ kind: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    const found = validateCatalogItemForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    // Content-only PATCH (name + price); activation is a separate mutation (AC-2).
    const priceGel = parseGelToTetri(values.priceGel);
    if (priceGel === null) return; // validated above; guards the seam
    setSubmitting(true);
    try {
      const out = await submitUpdateCatalogItem(
        { id: itemId, payload: { name: values.name.trim(), priceGel } },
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
        {t("en", "cafeCatalog.edit.loading")}
      </p>
    );
  }

  if (phase.kind === "not_found") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)" }}>{t("en", "cafeCatalog.edit.notFound")}</p>
        <Link href="/console/catalog/cafe-retail" className="btn-secondary">
          {t("en", "cafeCatalog.form.back")}
        </Link>
      </div>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)", margin: "0 0 var(--space-12)" }}>
          {t("en", "cafeCatalog.list.error")}
        </p>
        <button type="button" className="btn-secondary" onClick={() => void load()}>
          {t("en", "cafeCatalog.list.retry")}
        </button>
      </div>
    );
  }

  if (phase.kind === "updated") {
    return (
      <div className="card" role="status" aria-label={t("en", "cafeCatalog.edit.success.title")}>
        <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "cafeCatalog.edit.success.title")}</h1>
        <Link href="/console/catalog/cafe-retail" className="btn-primary">
          {t("en", "cafeCatalog.edit.success.backToList")}
        </Link>
      </div>
    );
  }

  return (
    <div className="card" role="region" aria-label={t("en", "cafeCatalog.edit.title")}>
      <h1 style={{ fontSize: "var(--space-32)" }}>{t("en", "cafeCatalog.edit.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "cafeCatalog.edit.title")}
      </p>
      <p>{t("en", "cafeCatalog.edit.subtitle")}</p>

      {/* EDGE-3 / D-3: non-retroactive pricing note — never blocks the edit. */}
      <p role="note" style={{ color: "var(--color-muted)", margin: "0 0 var(--space-16)" }}>
        {t("en", "cafeCatalog.edit.noRepricing")}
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
          {t("en", "cafeCatalog.form.error.server")}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate>
        <CafeFormFields values={values} errors={errors} ids={ids} kindDisabled onChange={setValues} />
        <div style={{ display: "flex", gap: "var(--space-12)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting
              ? t("en", "cafeCatalog.edit.submitting")
              : t("en", "cafeCatalog.edit.submit")}
          </button>
          <Link href="/console/catalog/cafe-retail" className="btn-secondary">
            {t("en", "cafeCatalog.form.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
