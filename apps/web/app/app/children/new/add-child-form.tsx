"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t, type MessageKey } from "../../../../lib/i18n";
import { createClient } from "../../../../lib/supabase/client";
import {
  apiBase,
  buildCreateBody,
  CHILD_PHOTOS_BUCKET,
  FREE_TEXT_MAX,
  FIELD_ORDER,
  NAME_MAX,
  submitCreateChild,
  uploadChildPhoto,
  validateAddChild,
  type AddChildFieldErrors,
  type AddChildFormValues,
  type ChildResponse,
} from "../../../../lib/profiles/children";

/**
 * Add child form + photo upload + create success / profile view —
 * us_create_child_profile (AC-1/AC-2/AC-4/AC-5; EDGE-1/EDGE-3/EDGE-4).
 *
 * Required name + DOB; optional sensitive/care fields + photo. Client validation
 * runs first (AC-4) and surfaces inline errors + a focusable summary (a11y); a
 * server 400 is mapped as a fallback. The photo is uploaded out-of-band to the
 * private child-photos bucket under the mother's own prefix (D-1) and only its
 * PATH is sent — a failed/oversized/unsupported upload is NON-BLOCKING: the
 * profile still saves and a retry is offered (EDGE-3, AC-1).
 *
 * SENSITIVE child health data is handled with care: nothing sensitive is echoed
 * into the toast, page title, or URL (the success view routes by :childId only);
 * the sensitive section is explicitly labelled restricted (§M+2). All copy via
 * i18n (ka+en); tokens only; a11y: real labels, aria-invalid + describedby,
 * focus moves to the first offending field on submit.
 */

type Phase = "form" | "created";
type PhotoState =
  | { kind: "none" }
  | { kind: "selected"; file: File; previewUrl: string }
  | { kind: "uploading"; file: File; previewUrl: string }
  | { kind: "failed"; file: File; previewUrl: string };

const EMPTY: AddChildFormValues = {
  name: "",
  dateOfBirth: "",
  allergies: "",
  medicalNotes: "",
  specialNeeds: "",
  preferences: "",
};

export function AddChildForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("form");
  const [created, setCreated] = useState<ChildResponse | null>(null);
  const [values, setValues] = useState<AddChildFormValues>(EMPTY);
  const [errors, setErrors] = useState<AddChildFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [photo, setPhoto] = useState<PhotoState>({ kind: "none" });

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
    currentPath: "/app/children/new",
  };

  /** Upload the chosen photo to Storage; resolve to a PATH or null (non-blocking). */
  async function resolvePhotoPath(): Promise<string | null> {
    if (photo.kind === "none") return null;
    setPhoto((p) => (p.kind === "none" ? p : { ...p, kind: "uploading" }));
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const motherId = user?.id;
      if (!motherId) {
        setPhoto((p) => (p.kind === "none" ? p : { ...p, kind: "failed" }));
        return null;
      }
      const out = await uploadChildPhoto(photo.file, {
        motherId,
        upload: (path, file) =>
          supabase.storage
            .from(CHILD_PHOTOS_BUCKET)
            .upload(path, file, { upsert: false })
            .then((r) => ({ error: r.error })),
      });
      if (out.status === "uploaded") return out.path;
      setPhoto((p) => (p.kind === "none" ? p : { ...p, kind: "failed" }));
      return null;
    } catch {
      setPhoto((p) => (p.kind === "none" ? p : { ...p, kind: "failed" }));
      return null;
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);

    const found = validateAddChild(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstError(found);
      return;
    }

    setSubmitting(true);
    try {
      // EDGE-3: a failed photo upload does NOT block creation — proceed with null.
      const photoPath = await resolvePhotoPath();
      const out = await submitCreateChild(buildCreateBody(values, photoPath), {
        apiBase: apiBase(),
        fetch,
        authz,
      });
      if (out.status === "created") {
        setCreated(out.child);
        setPhase("created");
      } else if (out.status === "validation_error") {
        setErrors(mapServerErrors(out.errors));
        focusFirstError(mapServerErrors(out.errors));
      } else {
        setServerError(true);
      }
    } catch (err) {
      if (err instanceof AuthzRedirect) return; // redirected; stop
      setServerError(true);
    }
    setSubmitting(false);
  }

  function focusFirstError(found: AddChildFieldErrors) {
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) fieldRefs.current[first]?.focus();
  }

  function onPickPhoto(file: File | undefined) {
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    setPhoto({ kind: "selected", file, previewUrl });
  }

  function removePhoto() {
    if (photo.kind !== "none") URL.revokeObjectURL(photo.previewUrl);
    setPhoto({ kind: "none" });
  }

  if (phase === "created" && created) {
    return <ChildProfileView child={created} onAddAnother={() => resetForm()} />;
  }

  function resetForm() {
    setValues(EMPTY);
    setErrors({});
    setServerError(false);
    removePhoto();
    setCreated(null);
    setPhase("form");
  }

  const errorKeys = FIELD_ORDER.filter((k) => errors[k]);

  return (
    <div className="card" role="region" aria-label={t("en", "children.add.title")}>
      <h1 style={{ margin: 0 }}>{t("en", "children.add.title")}</h1>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, "children.add.title")}
      </p>
      <p>{t("en", "children.add.subtitle")}</p>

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
          {t("en", "children.add.error.server")}
        </p>
      )}

      {/* Error summary (links jump focus to the offending field — a11y / AC-4). */}
      {errorKeys.length > 0 && (
        <div
          role="alert"
          style={{
            padding: "var(--space-12) var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--pill-error-bg)",
            margin: "0 0 var(--space-16)",
          }}
        >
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

          <TextField
            id={ids.name}
            label={t("en", "children.add.name.label")}
            value={values.name}
            error={errors.name ? t("en", errors.name) : null}
            maxLength={NAME_MAX}
            inputRef={(el) => (fieldRefs.current.name = el)}
            onChange={(v) => setValues((s) => ({ ...s, name: v }))}
          />

          <div className="field">
            <label htmlFor={ids.dob}>{t("en", "children.add.dob.label")}</label>
            <input
              id={ids.dob}
              ref={(el) => {
                fieldRefs.current.dateOfBirth = el;
              }}
              name="dateOfBirth"
              type="date"
              value={values.dateOfBirth}
              onChange={(e) => setValues((s) => ({ ...s, dateOfBirth: e.target.value }))}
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

          {/* Sensitivity banner — text + icon, never colour alone (a11y / §M+2). */}
          <p
            style={{
              display: "flex",
              gap: "var(--space-8)",
              padding: "var(--space-12) var(--space-16)",
              borderRadius: "var(--radius-md)",
              backgroundColor: "var(--color-primary-tint)",
              color: "var(--color-primary-hover)",
              margin: "var(--space-8) 0 var(--space-16)",
            }}
          >
            <span aria-hidden="true">🔒</span>
            <span>{t("en", "children.add.sensitivity.banner")}</span>
          </p>

          <TextAreaField
            id={ids.allergies}
            label={t("en", "children.add.allergies.label")}
            value={values.allergies}
            error={errors.allergies ? t("en", errors.allergies) : null}
            inputRef={(el) => (fieldRefs.current.allergies = el)}
            onChange={(v) => setValues((s) => ({ ...s, allergies: v }))}
          />
          <TextAreaField
            id={ids.medicalNotes}
            label={t("en", "children.add.medicalNotes.label")}
            value={values.medicalNotes}
            error={errors.medicalNotes ? t("en", errors.medicalNotes) : null}
            inputRef={(el) => (fieldRefs.current.medicalNotes = el)}
            onChange={(v) => setValues((s) => ({ ...s, medicalNotes: v }))}
          />
          <TextAreaField
            id={ids.specialNeeds}
            label={t("en", "children.add.specialNeeds.label")}
            value={values.specialNeeds}
            error={errors.specialNeeds ? t("en", errors.specialNeeds) : null}
            inputRef={(el) => (fieldRefs.current.specialNeeds = el)}
            onChange={(v) => setValues((s) => ({ ...s, specialNeeds: v }))}
          />
          <TextAreaField
            id={ids.preferences}
            label={t("en", "children.add.preferences.label")}
            value={values.preferences}
            error={errors.preferences ? t("en", errors.preferences) : null}
            inputRef={(el) => (fieldRefs.current.preferences = el)}
            onChange={(v) => setValues((s) => ({ ...s, preferences: v }))}
          />

          <PhotoControl photo={photo} onPick={onPickPhoto} onRemove={removePhoto} />
        </fieldset>

        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
          <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting ? t("en", "children.add.saving") : t("en", "children.add.save")}
          </button>
          <Link href="/app/children" className="btn-secondary">
            {t("en", "children.add.cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}

/** Map a server field-error map (snake or camel keys) to our i18n error keys. */
function mapServerErrors(serverErrors: Record<string, string>): AddChildFieldErrors {
  const out: AddChildFieldErrors = {};
  const has = (k: string) => k in serverErrors;
  if (has("name")) out.name = "children.add.error.nameRequired";
  if (has("dateOfBirth") || has("date_of_birth")) out.dateOfBirth = "children.add.error.dobInvalid";
  if (has("allergies")) out.allergies = "children.add.error.textTooLong";
  if (has("medicalNotes") || has("medical_notes"))
    out.medicalNotes = "children.add.error.textTooLong";
  if (has("specialNeeds") || has("special_needs"))
    out.specialNeeds = "children.add.error.textTooLong";
  if (has("preferences")) out.preferences = "children.add.error.textTooLong";
  return out;
}

function TextField(props: {
  id: string;
  label: string;
  value: string;
  error: string | null;
  maxLength?: number;
  inputRef: (el: HTMLInputElement | null) => void;
  onChange: (v: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        ref={props.inputRef}
        value={props.value}
        maxLength={props.maxLength}
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${props.id}-err` : undefined}
      />
      {props.error && (
        <span id={`${props.id}-err`} role="alert" className="field-error">
          {props.error}
        </span>
      )}
    </div>
  );
}

/** Textarea with a live character counter approaching the 2000-char cap (EDGE-4). */
function TextAreaField(props: {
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
        style={{
          padding: "var(--space-12) var(--space-16)",
          fontFamily: "var(--font-body)",
          fontSize: "15px",
          color: "var(--color-ink)",
          backgroundColor: "var(--color-surface)",
          border: "1.5px solid var(--color-border)",
          borderRadius: "var(--radius-md)",
          resize: "vertical",
        }}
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

/** In-form photo picker — optional; failure is non-blocking with a retry (EDGE-3). */
function PhotoControl(props: {
  photo: PhotoState;
  onPick: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const inputId = useId();
  const { photo } = props;
  return (
    <div className="field">
      <label htmlFor={inputId}>{t("en", "children.photo.add")}</label>
      <input
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => props.onPick(e.target.files?.[0])}
      />
      <span className="field-hint">{t("en", "children.photo.hint")}</span>

      {photo.kind !== "none" && (
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-12)" }}>
          {/* Local object-URL preview only; the sensitive Storage path is never put here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.previewUrl}
            alt={t("en", "children.photo.preview")}
            style={{
              width: "64px",
              height: "64px",
              objectFit: "cover",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--color-border)",
            }}
          />
          <button type="button" className="btn-secondary" onClick={props.onRemove}>
            {t("en", "children.photo.remove")}
          </button>
        </div>
      )}

      {photo.kind === "uploading" && (
        <span role="status" className="field-hint">
          {t("en", "children.photo.uploading")}
        </span>
      )}

      {photo.kind === "failed" && (
        <div role="alert" style={{ color: "var(--color-error)" }}>
          <p style={{ color: "var(--color-error)", margin: "var(--space-8) 0" }}>
            {t("en", "children.photo.failed")}
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => props.onPick(photo.file)}
          >
            {t("en", "children.photo.retry")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Create success / profile view — sensitive-aware (AC-1). Confirmation announced
 * via aria-live; sensitive section explicitly labelled restricted (§M+2). Owner
 * sees her own values; empty optionals render "Not provided", never blank gaps.
 */
export function ChildProfileView(props: { child: ChildResponse; onAddAnother: () => void }) {
  const { child } = props;
  const np = t("en", "children.view.notProvided");
  return (
    <div className="card" role="region" aria-label={t("en", "children.view.region")}>
      <p role="status" aria-live="polite" className="pill pill--settled">
        {t("en", "children.created.toast")}
      </p>

      <h1 style={{ margin: "var(--space-16) 0 var(--space-4)" }}>{child.name}</h1>

      <section
        style={{
          marginTop: "var(--space-24)",
          padding: "var(--space-16)",
          borderRadius: "var(--radius-md)",
          border: "1px solid var(--color-border)",
          backgroundColor: "var(--color-primary-tint)",
        }}
        aria-label={t("en", "children.view.sensitive.heading")}
      >
        <h2 style={{ display: "flex", gap: "var(--space-8)", fontSize: "18px" }}>
          <span aria-hidden="true">🔒</span>
          {t("en", "children.view.sensitive.heading")}
        </h2>
        <p className="field-hint">{t("en", "children.view.sensitive.note")}</p>
        <dl style={{ margin: 0 }}>
          <Row label={t("en", "children.add.allergies.label")} value={child.allergies ?? np} />
          <Row
            label={t("en", "children.add.medicalNotes.label")}
            value={child.medicalNotes ?? np}
          />
          <Row
            label={t("en", "children.add.specialNeeds.label")}
            value={child.specialNeeds ?? np}
          />
        </dl>
      </section>

      <dl style={{ marginTop: "var(--space-24)" }}>
        <Row label={t("en", "children.add.preferences.label")} value={child.preferences ?? np} />
      </dl>

      <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
        <Link href="/app/children" className="btn-primary">
          {t("en", "children.view.backToList")}
        </Link>
        <button type="button" className="btn-secondary" onClick={props.onAddAnother}>
          {t("en", "children.view.addAnother")}
        </button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ marginBottom: "var(--space-12)" }}>
      <dt style={{ fontSize: "13px", color: "var(--color-muted)" }}>{label}</dt>
      <dd style={{ margin: "var(--space-4) 0 0", color: "var(--color-body)" }}>{value}</dd>
    </div>
  );
}
