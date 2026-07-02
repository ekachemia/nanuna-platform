"use client";

import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  CATALOG_ITEM_KINDS,
  type CatalogItemFieldErrors,
  type CatalogItemFormValues,
  type CatalogItemKind,
} from "../../../../lib/billing/catalog-items";

/**
 * Shared field set for the create + edit café/retail item forms
 * (us_cafe_retail_catalog). Kind (enum select — EDGE-4: only cafe/retail are
 * offerable), name, and the VAT-inclusive price entered in GEL (the lib converts to
 * tetri on submit, §M+1). On edit the kind is fixed (the backend PATCH takes only
 * name/price), so `kindDisabled` locks the select. All copy via i18n; tokens only;
 * a11y: real <label htmlFor>, aria-invalid + aria-describedby on each field.
 */

const KIND_LABEL: Record<CatalogItemKind, MessageKey> = {
  cafe: "cafeCatalog.kind.cafe",
  retail: "cafeCatalog.kind.retail",
};

export function CafeFormFields({
  values,
  errors,
  ids,
  kindDisabled = false,
  onChange,
}: {
  values: CatalogItemFormValues;
  errors: CatalogItemFieldErrors;
  ids: { kind: string; name: string; price: string };
  kindDisabled?: boolean;
  onChange: (next: CatalogItemFormValues) => void;
}) {
  const t = useT();
  const set = (patch: Partial<CatalogItemFormValues>) => onChange({ ...values, ...patch });

  return (
    <>
      <div className="field">
        <label htmlFor={ids.kind}>{t("cafeCatalog.form.kind.label")}</label>
        <select
          id={ids.kind}
          name="kind"
          value={values.kind}
          disabled={kindDisabled}
          onChange={(e) => set({ kind: e.target.value as CatalogItemKind | "" })}
          aria-invalid={errors.kind ? true : undefined}
          aria-describedby={errors.kind ? `${ids.kind}-err` : undefined}
          style={{
            padding: "var(--space-12)",
            borderRadius: "var(--radius-sm)",
            border: "1.5px solid var(--color-border)",
            fontFamily: "var(--font-body)",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-ink)",
          }}
        >
          {/* Placeholder + ONLY the two valid kinds — invalid is unselectable (EDGE-4). */}
          <option value="">{t("cafeCatalog.form.kind.placeholder")}</option>
          {CATALOG_ITEM_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(KIND_LABEL[k])}
            </option>
          ))}
        </select>
        {errors.kind && (
          <span id={`${ids.kind}-err`} role="alert" className="field-error">
            {t(errors.kind)}
          </span>
        )}
      </div>

      <div className="field">
        <label htmlFor={ids.name}>{t("cafeCatalog.form.name.label")}</label>
        <input
          id={ids.name}
          name="name"
          type="text"
          value={values.name}
          onChange={(e) => set({ name: e.target.value })}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `${ids.name}-err` : undefined}
        />
        {errors.name && (
          <span id={`${ids.name}-err`} role="alert" className="field-error">
            {t(errors.name)}
          </span>
        )}
      </div>

      <div className="field">
        <label htmlFor={ids.price}>{t("cafeCatalog.form.price.label")}</label>
        <input
          id={ids.price}
          name="priceGel"
          type="text"
          inputMode="decimal"
          value={values.priceGel}
          onChange={(e) => set({ priceGel: e.target.value })}
          aria-invalid={errors.priceGel ? true : undefined}
          aria-describedby={`${ids.price}-hint${errors.priceGel ? ` ${ids.price}-err` : ""}`}
        />
        <span id={`${ids.price}-hint`} style={{ color: "var(--color-muted)" }}>
          {t("cafeCatalog.form.price.hint")}
        </span>
        {errors.priceGel && (
          <span id={`${ids.price}-err`} role="alert" className="field-error">
            {t(errors.priceGel)}
          </span>
        )}
      </div>
    </>
  );
}
