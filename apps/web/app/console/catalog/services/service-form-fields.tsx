"use client";

import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  SERVICE_CATEGORIES,
  type ServiceCategory,
  type ServiceFieldErrors,
  type ServiceFormValues,
} from "../../../../lib/scheduling/services";

/**
 * Shared field set for the create + edit service forms (us_service_catalog).
 * Name, category (enum select — EDGE-1: only the four valid categories are
 * offerable), default-duration hint, and the VAT-inclusive price entered in GEL
 * (the lib converts to tetri on submit). All copy via i18n; tokens only; a11y:
 * real <label htmlFor>, aria-invalid + aria-describedby on each field.
 */

const CATEGORY_LABEL: Record<ServiceCategory, MessageKey> = {
  hair: "catalog.category.hair",
  nail: "catalog.category.nail",
  facial: "catalog.category.facial",
  wellness: "catalog.category.wellness",
};

export function ServiceFormFields({
  values,
  errors,
  ids,
  onChange,
}: {
  values: ServiceFormValues;
  errors: ServiceFieldErrors;
  ids: { name: string; category: string; duration: string; price: string };
  onChange: (next: ServiceFormValues) => void;
}) {
  const t = useT();
  const set = (patch: Partial<ServiceFormValues>) => onChange({ ...values, ...patch });

  return (
    <>
      <div className="field">
        <label htmlFor={ids.name}>{t("catalog.form.name.label")}</label>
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
        <label htmlFor={ids.category}>{t("catalog.form.category.label")}</label>
        <select
          id={ids.category}
          name="category"
          value={values.category}
          onChange={(e) => set({ category: e.target.value as ServiceCategory | "" })}
          aria-invalid={errors.category ? true : undefined}
          aria-describedby={errors.category ? `${ids.category}-err` : undefined}
          style={{
            padding: "var(--space-12)",
            borderRadius: "var(--radius-sm)",
            border: "1.5px solid var(--color-border)",
            fontFamily: "var(--font-body)",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-ink)",
          }}
        >
          {/* Placeholder + ONLY the four valid categories — invalid is unselectable (EDGE-1). */}
          <option value="">{t("catalog.form.category.placeholder")}</option>
          {SERVICE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(CATEGORY_LABEL[c])}
            </option>
          ))}
        </select>
        {errors.category && (
          <span id={`${ids.category}-err`} role="alert" className="field-error">
            {t(errors.category)}
          </span>
        )}
      </div>

      <div className="field">
        <label htmlFor={ids.duration}>{t("catalog.form.duration.label")}</label>
        <input
          id={ids.duration}
          name="defaultDurationMin"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={values.defaultDurationMin}
          onChange={(e) => set({ defaultDurationMin: e.target.value })}
          aria-invalid={errors.defaultDurationMin ? true : undefined}
          aria-describedby={`${ids.duration}-hint${errors.defaultDurationMin ? ` ${ids.duration}-err` : ""}`}
        />
        <span id={`${ids.duration}-hint`} style={{ color: "var(--color-muted)" }}>
          {t("catalog.form.duration.hint")}
        </span>
        {errors.defaultDurationMin && (
          <span id={`${ids.duration}-err`} role="alert" className="field-error">
            {t(errors.defaultDurationMin)}
          </span>
        )}
      </div>

      <div className="field">
        <label htmlFor={ids.price}>{t("catalog.form.price.label")}</label>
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
          {t("catalog.form.price.hint")}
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
