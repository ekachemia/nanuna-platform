"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../../lib/auth/authz-fetch";
import { t, type MessageKey } from "../../../../../lib/i18n";
import {
  apiBase,
  buildUpdateBody,
  FIELD_ORDER,
  FREE_TEXT_MAX,
  getChild,
  isNoChange,
  NAME_MAX,
  submitUpdateChild,
  validateAddChild,
  type AddChildFieldErrors,
  type AddChildFormValues,
  type ChildResponse,
} from "../../../../../lib/profiles/children";

/**
 * Edit child form — us_edit_child_profile (AC-1; EDGE-3 partial-update / EDGE-4
 * clearing). Loads the child from the mother's own active list (getChild, via
 * authzFetch), pre-fills the same fields as Add, and PATCHes only the changed
 * fields (buildUpdateBody): a cleared care field is sent as explicit null (EDGE-4),
 * a true no-op is short-circuited (no request). Client validation runs first; a
 * server 400 maps as a fallback. `mother_id` is NEVER sent (§3). On success it
 * routes back to the read view. SENSITIVE child health data is never echoed into
 * the URL, title, or logs. All copy via i18n (ka+en); tokens only; a11y: real
 * labels, aria-invalid + describedby, focus to the first offending field, live
 * regions for load/error/no-change states.
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "notFound" }
  | { phase: "ready"; child: ChildResponse };

function valuesFromChild(child: ChildResponse): AddChildFormValues {
  return {
    name: child.name,
    dateOfBirth: child.dateOfBirth,
    allergies: child.allergies ?? "",
    medicalNotes: child.medicalNotes ?? "",
    specialNeeds: child.specialNeeds ?? "",
    preferences: child.preferences ?? "",
  };
}

export function EditChildForm({ childId }: { childId: string }) {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const [values, setValues] = useState<AddChildFormValues | null>(null);
  const [errors, setErrors] = useState<AddChildFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [noChange, setNoChange] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const ids = {
    name: useId(),
    dob: useId(),
    allergies: useId(),
    medicalNotes: useId(),
    specialNeeds: useId(),
    preferences: useId(),
  };
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/app/children/${childId}/edit`,
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await getChild(childId, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") {
        setValues(valuesFromChild(out.child));
        setState({ phase: "ready", child: out.child });
      } else if (out.status === "not_found") {
        setState({ phase: "notFound" });
      } else {
        setState({ phase: "error" });
      }
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (state.phase !== "ready" || !values) return;
    setServerError(false);
    setNoChange(false);

    const found = validateAddChild(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstError(found);
      return;
    }

    if (isNoChange(state.child, values)) {
      setNoChange(true);
      return;
    }

    setSubmitting(true);
    try {
      const out = await submitUpdateChild(childId, buildUpdateBody(state.child, values), {
        apiBase: apiBase(),
        fetch,
        authz,
      });
      if (out.status === "updated") {
        router.replace(`/app/children/${encodeURIComponent(childId)}`);
        return;
      } else if (out.status === "validation_error") {
        const mapped = mapServerErrors(out.errors);
        setErrors(mapped);
        focusFirstError(mapped);
      } else if (out.status === "not_found") {
        setState({ phase: "notFound" });
      } else {
        setServerError(true);
      }
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
      setServerError(true);
    }
    setSubmitting(false);
  }

  function focusFirstError(found: AddChildFieldErrors) {
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) fieldRefs.current[first]?.focus();
  }

  if (state.phase === "loading") {
    return (
      <div className="card" role="status" aria-live="polite">
        {t("en", "children.view.loading")}
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <div className="card" role="alert">
        <p style={{ color: "var(--color-error)" }}>{t("en", "children.view.error")}</p>
        <button type="button" className="btn-primary" onClick={() => void load()}>
          {t("en", "children.view.retry")}
        </button>
      </div>
    );
  }

  if (state.phase === "notFound") {
    return (
      <div className="card" role="region" aria-label={t("en", "children.view.notFound.heading")}>
        <h1 style={{ margin: "0 0 var(--space-8)" }}>{t("en", "children.view.notFound.heading")}</h1>
        <p style={{ color: "var(--color-body)" }}>{t("en", "children.view.notFound.body")}</p>
        <Link href="/app/children" className="btn-primary" style={{ marginTop: "var(--space-16)" }}>
          {t("en", "children.view.backToList")}
        </Link>
      </div>
    );
  }

  const v = values as AddChildFormValues;
  const errorKeys = FIELD_ORDER.filter((k) => errors[k]);

  return (
    <div className="card" role="region" aria-label={t("en", "children.edit.title")}>
      <h1 style={{ margin: 0 }}>{t("en", "children.edit.title")}</h1>
      <p>{t("en", "children.edit.subtitle")}</p>

      {serverError && (
        <p role="alert" tabIndex={-1} className="pill pill--error" style={{ display: "block", margin: "0 0 var(--space-16)" }}>
          {t("en", "children.add.error.server")}
        </p>
      )}

      {noChange && (
        <p role="status" aria-live="polite" className="field-hint" style={{ margin: "0 0 var(--space-16)" }}>
          {t("en", "children.edit.noChange")}
        </p>
      )}

      {errorKeys.length > 0 && (
        <div role="alert" style={{ padding: "var(--space-12) var(--space-16)", borderRadius: "var(--radius-md)", backgroundColor: "var(--pill-error-bg)", margin: "0 0 var(--space-16)" }}>
          <strong style={{ color: "var(--color-error)" }}>
            {t("en", "children.add.errorSummary.heading")}
          </strong>
          <ul style={{ margin: "var(--space-8) 0 0", paddingLeft: "var(--space-24)" }}>
            {errorKeys.map((k) => (
              <li key={k}>
                <a
                  href={`#${ids[k as keyof typeof ids]}`}
                  style={{ color: "var(--color-error)" }}
                  onClick={(e) => {
                    e.preventDefault();
                    fieldRefs.current[k]?.focus();
                  }}
                >
                  {t("en", errors[k] as MessageKey)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={onSubmit} noValidate>
        <fieldset style={{ border: "none", padding: 0, margin: "0 0 var(--space-24)" }}>
          <legend style={{ fontWeight: 600, color: "var(--color-ink)" }}>
            {t("en", "children.add.required.heading")}
          </legend>

          <div className="field">
            <label htmlFor={ids.name}>{t("en", "children.add.name.label")}</label>
            <input
              id={ids.name}
              ref={(el) => {
                fieldRefs.current.name = el;
              }}
              value={v.name}
              maxLength={NAME_MAX}
              onChange={(e) => setValues((s) => ({ ...(s as AddChildFormValues), name: e.target.value }))}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${ids.name}-err` : undefined}
            />
            {errors.name && (
              <span id={`${ids.name}-err`} role="alert" className="field-error">
                {t("en", errors.name)}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor={ids.dob}>{t("en", "children.add.dob.label")}</label>
            <input
              id={ids.dob}
              ref={(el) => {
                fieldRefs.current.dateOfBirth = el;
              }}
              type="date"
              value={v.dateOfBirth}
              onChange={(e) => setValues((s) => ({ ...(s as AddChildFormValues), dateOfBirth: e.target.value }))}
              aria-invalid={errors.dateOfBirth ? true : undefined}
              aria-describedby={errors.dateOfBirth ? `${ids.dob}-err` : undefined}
            />
            {errors.dateOfBirth && (
              <span id={`${ids.dob}-err`} role="alert" className="field-error">
                {t("en", errors.dateOfBirth)}
              </span>
            )}
          </div>
        </fieldset>

        <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 600, color: "var(--color-ink)" }}>
            {t("en", "children.add.optional.heading")}
          </legend>
          <p style={{ display: "flex", gap: "var(--space-8)", padding: "var(--space-12) var(--space-16)", borderRadius: "var(--radius-md)", backgroundColor: "var(--color-primary-tint)", color: "var(--color-primary-hover)", margin: "var(--space-8) 0 var(--space-16)" }}>
            <span aria-hidden="true">🔒</span>
            <span>{t("en", "children.add.sensitivity.banner")}</span>
          </p>

          <EditTextArea id={ids.allergies} label={t("en", "children.add.allergies.label")} value={v.allergies} error={errors.allergies ? t("en", errors.allergies) : null} inputRef={(el) => (fieldRefs.current.allergies = el)} onChange={(val) => setValues((s) => ({ ...(s as AddChildFormValues), allergies: val }))} />
          <EditTextArea id={ids.medicalNotes} label={t("en", "children.add.medicalNotes.label")} value={v.medicalNotes} error={errors.medicalNotes ? t("en", errors.medicalNotes) : null} inputRef={(el) => (fieldRefs.current.medicalNotes = el)} onChange={(val) => setValues((s) => ({ ...(s as AddChildFormValues), medicalNotes: val }))} />
          <EditTextArea id={ids.specialNeeds} label={t("en", "children.add.specialNeeds.label")} value={v.specialNeeds} error={errors.specialNeeds ? t("en", errors.specialNeeds) : null} inputRef={(el) => (fieldRefs.current.specialNeeds = el)} onChange={(val) => setValues((s) => ({ ...(s as AddChildFormValues), specialNeeds: val }))} />
          <EditTextArea id={ids.preferences} label={t("en", "children.add.preferences.label")} value={v.preferences} error={errors.preferences ? t("en", errors.preferences) : null} inputRef={(el) => (fieldRefs.current.preferences = el)} onChange={(val) => setValues((s) => ({ ...(s as AddChildFormValues), preferences: val }))} />
        </fieldset>

        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting ? t("en", "children.edit.saving") : t("en", "children.edit.save")}
          </button>
          <Link href={`/app/children/${encodeURIComponent(childId)}`} className="btn-secondary">
            {t("en", "children.edit.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}

function mapServerErrors(serverErrors: Record<string, string>): AddChildFieldErrors {
  const out: AddChildFieldErrors = {};
  const has = (k: string) => k in serverErrors;
  if (has("name")) out.name = "children.add.error.nameRequired";
  if (has("dateOfBirth") || has("date_of_birth")) out.dateOfBirth = "children.add.error.dobInvalid";
  if (has("allergies")) out.allergies = "children.add.error.textTooLong";
  if (has("medicalNotes") || has("medical_notes")) out.medicalNotes = "children.add.error.textTooLong";
  if (has("specialNeeds") || has("special_needs")) out.specialNeeds = "children.add.error.textTooLong";
  if (has("preferences")) out.preferences = "children.add.error.textTooLong";
  return out;
}

function EditTextArea(props: {
  id: string;
  label: string;
  value: string;
  error: string | null;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  onChange: (v: string) => void;
}) {
  const count = t("en", "children.add.charCount")
    .replace("{n}", String(props.value.length))
    .replace("{max}", String(FREE_TEXT_MAX));
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <textarea
        id={props.id}
        ref={props.inputRef}
        value={props.value}
        rows={2}
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={`${props.id}-count${props.error ? ` ${props.id}-err` : ""}`}
        style={{ padding: "var(--space-12) var(--space-16)", fontFamily: "var(--font-body)", fontSize: "15px", color: "var(--color-ink)", backgroundColor: "var(--color-surface)", border: "1.5px solid var(--color-border)", borderRadius: "var(--radius-md)", resize: "vertical" }}
      />
      <span id={`${props.id}-count`} className="field-hint">
        {count}
      </span>
      {props.error && (
        <span id={`${props.id}-err`} role="alert" className="field-error">
          {props.error}
        </span>
      )}
    </div>
  );
}
