"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { DEFAULT_LOCALE, t, type MessageKey } from "../../../lib/i18n";
import {
  buildUpdateBody,
  childToFormValues,
  FIELD_ORDER,
  FREE_TEXT_MAX,
  isNoChange,
  NAME_MAX,
  validateAddChild,
  type AddChildFieldErrors,
  type AddChildFormValues,
  type ChildResponse,
} from "../../../lib/profiles/children";
import {
  apiBase,
  buildCreateOnBehalfBody,
  submitArchiveOnBehalf,
  submitCreateOnBehalf,
  submitUpdateOnBehalf,
  validateMotherId,
  type MotherSelectError,
} from "../../../lib/profiles/reception";

/**
 * Reception desk — manage a child profile ON A MOTHER'S BEHALF
 * (us_reception_manage_child; AC-1..AC-5, EDGE-1/EDGE-2/EDGE-5).
 *
 * Flow: (1) the operator enters + CONFIRMS the target mother's ID (EDGE-1/D-4 —
 * the contract requires the confirmed motherId; the backend has no search,
 * NFR-2), then (2) creates a child on her behalf, or loads an existing child by
 * ID to edit / archive it. A persistent attribution chip makes clear every change
 * is recorded as the OPERATOR, on the mother's behalf (D-1, §M+2) — there is no
 * actorId input; the server derives the actor from the session (EDGE-4).
 *
 * Field rules, validation and sensitivity reuse self-service verbatim (AC-3, D-2).
 * SENSITIVE child health data (allergies / medical_notes / photo) is never placed
 * in the URL, page title, or any log; the desk posts via fetch and routes by ID
 * only. All reception calls go through authzFetch, so a non-operator 403 redirects
 * to /403 and never paints another mother's data (AC-4 / EDGE-5 UI gate).
 *
 * All copy via i18n (ka+en); tokens only; required states reachable: select-mother,
 * submitting, created, mother_not_found, edit, edit-saved, archive-confirm,
 * archive-done, in-care block, error.
 */

const EMPTY: AddChildFormValues = {
  name: "",
  dateOfBirth: "",
  allergies: "",
  medicalNotes: "",
  specialNeeds: "",
  preferences: "",
};

export function ReceptionDesk() {
  const router = useRouter();
  const [motherId, setMotherId] = useState("");
  const [confirmedMother, setConfirmedMother] = useState<string | null>(null);
  const [motherError, setMotherError] = useState<MotherSelectError | null>(null);
  const motherFieldId = useId();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/children",
  };

  function confirmMother(e: React.FormEvent) {
    e.preventDefault();
    const err = validateMotherId(motherId);
    setMotherError(err);
    if (!err) setConfirmedMother(motherId.trim());
  }

  function changeMother() {
    setConfirmedMother(null);
    setMotherError(null);
  }

  return (
    <section aria-label={t("en", "reception.title")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("en", "reception.title")}</h1>
        <p lang="ka" style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t(DEFAULT_LOCALE, "reception.title")}
        </p>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("en", "reception.subtitle")}
        </p>
      </header>

      {/* Persistent attribution indicator — change recorded as operator on behalf. */}
      <AttributionChip />

      {confirmedMother === null ? (
        <form className="card" onSubmit={confirmMother} noValidate>
          <h2 style={{ fontSize: "20px", marginTop: 0 }}>{t("en", "reception.mother.heading")}</h2>
          <p style={{ color: "var(--color-muted)" }}>{t("en", "reception.mother.help")}</p>
          <div className="field">
            <label htmlFor={motherFieldId}>{t("en", "reception.mother.label")}</label>
            <input
              id={motherFieldId}
              name="motherId"
              value={motherId}
              onChange={(e) => setMotherId(e.target.value)}
              aria-invalid={motherError ? true : undefined}
              aria-describedby={motherError ? `${motherFieldId}-err` : undefined}
            />
            {motherError && (
              <span id={`${motherFieldId}-err`} role="alert" className="field-error">
                {t("en", motherError)}
              </span>
            )}
          </div>
          <button type="submit" className="btn-primary">
            {t("en", "reception.mother.confirm")}
          </button>
        </form>
      ) : (
        <ManagePanel motherId={confirmedMother} authz={authz} onChangeMother={changeMother} />
      )}
    </section>
  );
}

/** The on-behalf attribution chip (D-1, §M+2) — text + icon, never colour alone. */
function AttributionChip() {
  return (
    <p
      role="note"
      aria-label={t("en", "reception.attribution.region")}
      style={{
        display: "flex",
        gap: "var(--space-8)",
        alignItems: "center",
        padding: "var(--space-12) var(--space-16)",
        borderRadius: "var(--radius-md)",
        backgroundColor: "var(--color-primary-tint)",
        color: "var(--color-primary-hover)",
        margin: "0 0 var(--space-24)",
      }}
    >
      <span aria-hidden="true">👤</span>
      <span>{t("en", "reception.attribution")}</span>
    </p>
  );
}

type ManageMode = "menu" | "add" | "edit";

function ManagePanel(props: {
  motherId: string;
  authz: AuthzFetchDeps;
  onChangeMother: () => void;
}) {
  const { motherId, authz } = props;
  const [mode, setMode] = useState<ManageMode>("menu");
  const [editChild, setEditChild] = useState<ChildResponse | null>(null);

  return (
    <div className="card">
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-12)",
          marginBottom: "var(--space-16)",
        }}
      >
        <div>
          <h2 style={{ fontSize: "20px", margin: 0 }}>{t("en", "reception.manage.heading")}</h2>
          {/* The selected mother reference (an opaque id the operator confirmed) —
              no child health data is ever shown here. */}
          <p className="field-hint" style={{ margin: "var(--space-4) 0 0" }}>
            {t("en", "reception.mother.selected")}: <code>{motherId}</code>
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={props.onChangeMother}>
          {t("en", "reception.mother.change")}
        </button>
      </header>

      {mode === "menu" && (
        <div style={{ display: "flex", gap: "var(--space-12)", flexWrap: "wrap" }}>
          <button type="button" className="btn-primary" onClick={() => setMode("add")}>
            {t("en", "reception.manage.add")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setEditChild(null);
              setMode("edit");
            }}
          >
            {t("en", "reception.manage.edit")}
          </button>
        </div>
      )}

      {mode === "add" && (
        <AddOnBehalf
          motherId={motherId}
          authz={authz}
          onDone={() => setMode("menu")}
        />
      )}

      {mode === "edit" && !editChild && (
        <LoadChild authz={authz} onLoaded={(c) => setEditChild(c)} onCancel={() => setMode("menu")} />
      )}

      {mode === "edit" && editChild && (
        <EditOnBehalf
          child={editChild}
          authz={authz}
          onDone={() => {
            setEditChild(null);
            setMode("menu");
          }}
        />
      )}
    </div>
  );
}

/** Inline child form shared by add + edit (mirrors the self-service field set, AC-3). */
function ChildFields(props: {
  values: AddChildFormValues;
  errors: AddChildFieldErrors;
  setValues: (updater: (s: AddChildFormValues) => AddChildFormValues) => void;
  refs: React.MutableRefObject<Record<string, HTMLElement | null>>;
}) {
  const { values, errors, setValues, refs } = props;
  const ids = {
    name: useId(),
    dob: useId(),
    allergies: useId(),
    medicalNotes: useId(),
    specialNeeds: useId(),
    preferences: useId(),
  };

  return (
    <>
      <fieldset style={{ border: "none", padding: 0, margin: "0 0 var(--space-24)" }}>
        <legend style={{ fontWeight: 600, color: "var(--color-ink)" }}>
          {t("en", "children.add.required.heading")}
        </legend>
        <div className="field">
          <label htmlFor={ids.name}>{t("en", "children.add.name.label")}</label>
          <input
            id={ids.name}
            ref={(el) => {
              refs.current.name = el;
            }}
            value={values.name}
            maxLength={NAME_MAX}
            onChange={(e) => setValues((s) => ({ ...s, name: e.target.value }))}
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
              refs.current.dateOfBirth = el;
            }}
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
        <CareField
          id={ids.allergies}
          labelKey="children.add.allergies.label"
          value={values.allergies}
          error={errors.allergies ?? null}
          inputRef={(el) => (refs.current.allergies = el)}
          onChange={(v) => setValues((s) => ({ ...s, allergies: v }))}
        />
        <CareField
          id={ids.medicalNotes}
          labelKey="children.add.medicalNotes.label"
          value={values.medicalNotes}
          error={errors.medicalNotes ?? null}
          inputRef={(el) => (refs.current.medicalNotes = el)}
          onChange={(v) => setValues((s) => ({ ...s, medicalNotes: v }))}
        />
        <CareField
          id={ids.specialNeeds}
          labelKey="children.add.specialNeeds.label"
          value={values.specialNeeds}
          error={errors.specialNeeds ?? null}
          inputRef={(el) => (refs.current.specialNeeds = el)}
          onChange={(v) => setValues((s) => ({ ...s, specialNeeds: v }))}
        />
        <CareField
          id={ids.preferences}
          labelKey="children.add.preferences.label"
          value={values.preferences}
          error={errors.preferences ?? null}
          inputRef={(el) => (refs.current.preferences = el)}
          onChange={(v) => setValues((s) => ({ ...s, preferences: v }))}
        />
      </fieldset>
    </>
  );
}

function CareField(props: {
  id: string;
  labelKey: MessageKey;
  value: string;
  error: AddChildFieldErrors[keyof AddChildFieldErrors] | null;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  onChange: (v: string) => void;
}) {
  const count = t("en", "children.add.charCount")
    .replace("{n}", String(props.value.length))
    .replace("{max}", String(FREE_TEXT_MAX));
  return (
    <div className="field">
      <label htmlFor={props.id}>{t("en", props.labelKey)}</label>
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
          {t("en", props.error)}
        </span>
      )}
    </div>
  );
}

/** Create a child on the confirmed mother's behalf (AC-1 / EDGE-2). */
function AddOnBehalf(props: {
  motherId: string;
  authz: AuthzFetchDeps;
  onDone: () => void;
}) {
  const [values, setValues] = useState<AddChildFormValues>(EMPTY);
  const [errors, setErrors] = useState<AddChildFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [motherNotFound, setMotherNotFound] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<ChildResponse | null>(null);
  const refs = useRef<Record<string, HTMLElement | null>>({});

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    setMotherNotFound(false);
    const found = validateAddChild(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = FIELD_ORDER.find((k) => found[k]);
      if (first) refs.current[first]?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const out = await submitCreateOnBehalf(
        buildCreateOnBehalfBody(props.motherId, values, null),
        { apiBase: apiBase(), fetch, authz: props.authz },
      );
      if (out.status === "created") setCreated(out.child);
      else if (out.status === "mother_not_found") setMotherNotFound(true);
      else if (out.status === "validation_error") setServerError(true);
      else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return; // redirected; stop
      setServerError(true);
    }
    setSubmitting(false);
  }

  if (created) {
    return (
      <div role="region" aria-label={t("en", "reception.created.toast")}>
        <p role="status" aria-live="polite" className="pill pill--settled">
          {t("en", "reception.created.toast")}
        </p>
        <h3 style={{ margin: "var(--space-16) 0 var(--space-4)" }}>{created.name}</h3>
        <button type="button" className="btn-secondary" onClick={props.onDone}>
          {t("en", "children.view.backToList")}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t("en", "reception.manage.add")}>
      {motherNotFound && (
        <p role="alert" tabIndex={-1} className="field-error" style={{ marginBottom: "var(--space-16)" }}>
          {t("en", "reception.mother.error.notFound")}
        </p>
      )}
      {serverError && (
        <p role="alert" tabIndex={-1} className="field-error" style={{ marginBottom: "var(--space-16)" }}>
          {t("en", "children.add.error.server")}
        </p>
      )}
      <ChildFields values={values} errors={errors} setValues={setValues} refs={refs} />
      <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
        <button type="submit" className="btn-primary" disabled={submitting} aria-busy={submitting}>
          {submitting ? t("en", "children.add.saving") : t("en", "children.add.save")}
        </button>
        <button type="button" className="btn-secondary" onClick={props.onDone}>
          {t("en", "children.add.cancel")}
        </button>
      </div>
    </form>
  );
}

/**
 * Load an existing child by ID to edit it (the reception surface has no list/GET;
 * the operator supplies the child ID). A successful edit/archive confirms the row
 * exists — a non-managed/missing ID surfaces not_found neutrally (EDGE-1).
 */
function LoadChild(props: {
  authz: AuthzFetchDeps;
  onLoaded: (child: ChildResponse) => void;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const [childId, setChildId] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onLoad(e: React.FormEvent) {
    e.preventDefault();
    setNotFound(false);
    const id = childId.trim();
    if (id.length === 0) {
      setNotFound(true);
      return;
    }
    setLoading(true);
    try {
      // A no-op PATCH ({}) resolves the row server-side without mutating it: an
      // updated ChildResponse confirms the managed child exists and pre-fills the
      // edit form; a 404 is the neutral not_found (EDGE-1).
      const out = await submitUpdateOnBehalf(id, {}, { apiBase: apiBase(), fetch, authz: props.authz });
      if (out.status === "updated") props.onLoaded(out.child);
      else setNotFound(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
      setNotFound(true);
    }
    setLoading(false);
  }

  return (
    <form onSubmit={onLoad} noValidate aria-label={t("en", "reception.manage.edit")}>
      <p style={{ color: "var(--color-muted)" }}>{t("en", "reception.manage.editHelp")}</p>
      <div className="field">
        <label htmlFor={fieldId}>{t("en", "reception.manage.childId.label")}</label>
        <input
          id={fieldId}
          value={childId}
          onChange={(e) => setChildId(e.target.value)}
          aria-invalid={notFound ? true : undefined}
          aria-describedby={notFound ? `${fieldId}-err` : undefined}
        />
        {notFound && (
          <span id={`${fieldId}-err`} role="alert" className="field-error">
            {t("en", "reception.manage.notFound")}
          </span>
        )}
      </div>
      <div style={{ display: "flex", gap: "var(--space-12)" }}>
        <button type="submit" className="btn-primary" disabled={loading} aria-busy={loading}>
          {t("en", "reception.manage.load")}
        </button>
        <button type="button" className="btn-secondary" onClick={props.onCancel}>
          {t("en", "children.add.cancel")}
        </button>
      </div>
    </form>
  );
}

type ArchivePhase = "idle" | "confirm" | "blocked" | "done" | "already";

/** Edit + archive an existing child on the mother's behalf (AC-2 / AC-5). */
function EditOnBehalf(props: {
  child: ChildResponse;
  authz: AuthzFetchDeps;
  onDone: () => void;
}) {
  const [child, setChild] = useState<ChildResponse>(props.child);
  const [values, setValues] = useState<AddChildFormValues>(childToFormValues(props.child));
  const [errors, setErrors] = useState<AddChildFieldErrors>({});
  const [serverError, setServerError] = useState(false);
  const [noChange, setNoChange] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [archivePhase, setArchivePhase] = useState<ArchivePhase>("idle");
  const [archiving, setArchiving] = useState(false);
  const refs = useRef<Record<string, HTMLElement | null>>({});

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setServerError(false);
    setNoChange(false);
    setSaved(false);
    const found = validateAddChild(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = FIELD_ORDER.find((k) => found[k]);
      if (first) refs.current[first]?.focus();
      return;
    }
    if (isNoChange(child, values)) {
      setNoChange(true);
      return;
    }
    setSaving(true);
    try {
      const out = await submitUpdateOnBehalf(child.id, buildUpdateBody(child, values), {
        apiBase: apiBase(),
        fetch,
        authz: props.authz,
      });
      if (out.status === "updated") {
        setChild(out.child);
        setValues(childToFormValues(out.child));
        setSaved(true);
      } else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
      setServerError(true);
    }
    setSaving(false);
  }

  async function doArchive() {
    setArchiving(true);
    try {
      const out = await submitArchiveOnBehalf(child.id, {
        apiBase: apiBase(),
        fetch,
        authz: props.authz,
      });
      if (out.status === "archived") setArchivePhase("done");
      else if (out.status === "child_in_care") setArchivePhase("blocked");
      else if (out.status === "already_archived") setArchivePhase("already");
      else setServerError(true);
    } catch (err) {
      if (err instanceof AuthzRedirect) return;
      setServerError(true);
    }
    setArchiving(false);
  }

  if (archivePhase === "done") {
    return (
      <div role="status" aria-live="polite">
        <p className="pill pill--settled">{t("en", "reception.archive.done")}</p>
        <button type="button" className="btn-secondary" onClick={props.onDone}>
          {t("en", "children.view.backToList")}
        </button>
      </div>
    );
  }

  return (
    <div>
      <h3 style={{ margin: "0 0 var(--space-8)" }}>{t("en", "reception.edit.heading")}</h3>

      {saved && (
        <p role="status" className="pill pill--settled" style={{ marginBottom: "var(--space-16)" }}>
          {t("en", "reception.edit.saved")}
        </p>
      )}
      {noChange && (
        <p role="status" className="field-hint" style={{ marginBottom: "var(--space-16)" }}>
          {t("en", "reception.edit.noChange")}
        </p>
      )}
      {serverError && (
        <p role="alert" tabIndex={-1} className="field-error" style={{ marginBottom: "var(--space-16)" }}>
          {t("en", "children.add.error.server")}
        </p>
      )}
      {archivePhase === "already" && (
        <p role="status" className="field-hint" style={{ marginBottom: "var(--space-16)" }}>
          {t("en", "reception.archive.alreadyArchived")}
        </p>
      )}

      <form onSubmit={onSave} noValidate aria-label={t("en", "reception.edit.heading")}>
        <ChildFields values={values} errors={errors} setValues={setValues} refs={refs} />
        <div style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
          <button type="submit" className="btn-primary" disabled={saving} aria-busy={saving}>
            {saving ? t("en", "reception.edit.saving") : t("en", "reception.edit.save")}
          </button>
          <button type="button" className="btn-secondary" onClick={props.onDone}>
            {t("en", "children.add.cancel")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setArchivePhase("confirm")}
          >
            {t("en", "reception.edit.archive")}
          </button>
        </div>
      </form>

      {archivePhase === "confirm" && (
        <div
          role="dialog"
          aria-label={t("en", "reception.archive.confirm.heading")}
          style={{
            marginTop: "var(--space-24)",
            padding: "var(--space-16)",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--color-border)",
          }}
        >
          <h4 style={{ marginTop: 0 }}>{t("en", "reception.archive.confirm.heading")}</h4>
          <p>{t("en", "reception.archive.confirm.body")}</p>
          <div style={{ display: "flex", gap: "var(--space-12)" }}>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void doArchive()}
              disabled={archiving}
              aria-busy={archiving}
            >
              {archiving
                ? t("en", "reception.archive.archiving")
                : t("en", "reception.archive.confirm.action")}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setArchivePhase("idle")}
            >
              {t("en", "reception.archive.confirm.cancel")}
            </button>
          </div>
        </div>
      )}

      {archivePhase === "blocked" && (
        <div
          role="alert"
          style={{
            marginTop: "var(--space-24)",
            padding: "var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--pill-error-bg)",
          }}
        >
          <h4 style={{ marginTop: 0, color: "var(--color-error)" }}>
            {t("en", "reception.archive.blocked.heading")}
          </h4>
          <p style={{ color: "var(--color-error)" }}>
            {t("en", "reception.archive.blocked.body")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => setArchivePhase("idle")}>
            {t("en", "reception.archive.blocked.dismiss")}
          </button>
        </div>
      )}
    </div>
  );
}
