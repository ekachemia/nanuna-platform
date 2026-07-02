"use client";

import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  PROVIDER_CATEGORIES,
  type ProviderCategory,
  type ProviderFieldErrors,
  type ProviderFormValues,
} from "../../../../lib/scheduling/resources";

/**
 * Shared field set for the create + edit provider forms (us_providers_rooms).
 * Name (required, EDGE-4) + category (enum select — EDGE-2: only the four valid
 * categories are offerable; category is descriptive metadata in v1, Q-1/OOS-2).
 * All copy via i18n; tokens only; a11y: real <label htmlFor>, aria-invalid +
 * aria-describedby on each field.
 */

const CATEGORY_LABEL: Record<ProviderCategory, MessageKey> = {
  hair: "resources.category.hair",
  nail: "resources.category.nail",
  facial: "resources.category.facial",
  wellness: "resources.category.wellness",
};

export function ProviderFormFields({
  values,
  errors,
  ids,
  onChange,
}: {
  values: ProviderFormValues;
  errors: ProviderFieldErrors;
  ids: { name: string; category: string };
  onChange: (next: ProviderFormValues) => void;
}) {
  const t = useT();
  const set = (patch: Partial<ProviderFormValues>) => onChange({ ...values, ...patch });

  return (
    <>
      <div className="field">
        <label htmlFor={ids.name}>{t("resources.form.name.label")}</label>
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
        <label htmlFor={ids.category}>{t("resources.form.category.label")}</label>
        <select
          id={ids.category}
          name="category"
          value={values.category}
          onChange={(e) => set({ category: e.target.value as ProviderCategory | "" })}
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
          {/* Placeholder + ONLY the four valid categories — invalid is unselectable (EDGE-2). */}
          <option value="">{t("resources.form.category.placeholder")}</option>
          {PROVIDER_CATEGORIES.map((c) => (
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
    </>
  );
}
