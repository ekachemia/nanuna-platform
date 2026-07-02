"use client";

import type { RoomFieldErrors, RoomFormValues } from "../../../../lib/scheduling/resources";
import { useT } from "../../../../lib/i18n/locale-context";

/**
 * Shared field set for the create + edit room forms (us_providers_rooms). Rooms have
 * only a name (required, EDGE-4) — no category (AC-2, UX-D4). All copy via i18n;
 * tokens only; a11y: real <label htmlFor>, aria-invalid + aria-describedby.
 */

export function RoomFormFields({
  values,
  errors,
  ids,
  onChange,
}: {
  values: RoomFormValues;
  errors: RoomFieldErrors;
  ids: { name: string };
  onChange: (next: RoomFormValues) => void;
}) {
  const t = useT();
  return (
    <div className="field">
      <label htmlFor={ids.name}>{t("resources.form.roomName.label")}</label>
      <input
        id={ids.name}
        name="name"
        type="text"
        value={values.name}
        onChange={(e) => onChange({ name: e.target.value })}
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? `${ids.name}-err` : undefined}
      />
      {errors.name && (
        <span id={`${ids.name}-err`} role="alert" className="field-error">
          {t(errors.name)}
        </span>
      )}
    </div>
  );
}
