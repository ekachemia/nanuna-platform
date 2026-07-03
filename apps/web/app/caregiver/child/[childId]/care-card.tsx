"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  loadActivityFeed,
  loadCareCard,
  submitLogActivity,
  validateNote,
  type ActivityEntry,
  type ActivityNoteError,
  type ChildCareCard,
} from "../../../../lib/childcare/dashboard";
import { formatTime } from "../../caregiver-dashboard";

/**
 * Child care card + log activity — us_nanuna_dashboard (J5; AC-2, AC-3, AC-4, EDGE-2,
 * EDGE-3). Read-only over CHILDREN (OOS-3): sensitive safety data first
 * (allergies / medical / special-needs / preferences, AC-2), then a lightweight
 * log-activity form and her recent entries for this child.
 *
 * Scope discipline (ux DL-3): every fetch is scoped server-side by auth.uid(); the
 * :childId in the path only FILTERS within her already-scoped in_care set. A guessed/
 * non-assigned id (EDGE-3 IDOR) or a child released mid-session (EDGE-2) yields a 403
 * with NO data — surfaced INLINE as a calm "no longer in your care" notice with a way
 * back to the dashboard (not a bounce to /403), so a mid-session release reads as a
 * neutral state, never an error (ux EDGE-2). A 401 (session expiry) still redirects to
 * login via the binding. No billing/visit/money data appears anywhere (AC-5).
 *
 * Required UI states, all reachable + keyboard-operable (ux WCAG AA): loading, error+
 * retry, not-yours (EDGE-2/EDGE-3), the care card (success), plus the activity form's
 * inline validation, saving (busy), success confirmation, and its own empty feed. All
 * safety sections use proper headings so a screen reader can jump to "Allergies"
 * directly; safety info is text (never colour alone). All copy via i18n (ka+en,
 * useT()); design tokens only.
 */

type CardState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "not_yours" }
  | { phase: "ready"; card: ChildCareCard };

export function CareCard({ childId }: { childId: string }) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<CardState>({ phase: "loading" });

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: `/caregiver/child/${childId}`,
  };

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await loadCareCard(childId, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", card: out.card });
      else if (out.status === "forbidden") setState({ phase: "not_yours" });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // session expiry redirected; stop
      setState({ phase: "error" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label={t("caregiver.card.region")}>
      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("caregiver.card.loading")}
        </p>
      )}

      {state.phase === "error" && (
        <div
          role="alert"
          style={{
            padding: "var(--space-16)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--pill-error-bg)",
            color: "var(--color-error)",
          }}
        >
          <p style={{ margin: "0 0 var(--space-12)", color: "var(--color-error)" }}>
            {t("caregiver.card.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("caregiver.card.retry")}
          </button>
        </div>
      )}

      {state.phase === "not_yours" && <NotYoursNotice />}

      {state.phase === "ready" && (
        <>
          <CardHeader card={state.card} />
          <SafetySections card={state.card} />
          <LogActivity childId={state.card.childId} authz={authz} onReleased={() => setState({ phase: "not_yours" })} />
        </>
      )}
    </section>
  );
}

/** EDGE-2 / EDGE-3 — not (or no longer) her child: calm notice, no data, way back. */
function NotYoursNotice() {
  const t = useT();
  return (
    <div
      role="alert"
      className="card"
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-12)" }}
    >
      <h1 style={{ margin: 0, fontSize: "var(--space-32)" }}>
        {t("caregiver.card.notYours.heading")}
      </h1>
      <p style={{ margin: 0, color: "var(--color-body)" }}>
        {t("caregiver.card.notYours.body")}
      </p>
      <Link href="/caregiver" className="btn-primary" style={{ alignSelf: "flex-start" }}>
        {t("caregiver.card.notYours.back")}
      </Link>
    </div>
  );
}

/** Identity header: name, age, time in care. No sensitive value in the title (§M+2). */
function CardHeader({ card }: { card: ChildCareCard }) {
  const t = useT();
  return (
    <header style={{ marginBottom: "var(--space-24)" }}>
      <Link href="/caregiver" style={{ color: "var(--color-muted)", fontSize: "14px" }}>
        ← {t("caregiver.card.back")}
      </Link>
      <h1 style={{ margin: "var(--space-8) 0 0" }}>{card.name}</h1>
      <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
        {t("caregiver.dashboard.age").replace("{n}", String(card.ageYears))}
        {" · "}
        {t("caregiver.dashboard.inCareSince").replace("{time}", formatTime(card.inCareSince))}
      </p>
    </header>
  );
}

/** Safety-critical, read-only sections (AC-2). Empty field ⇒ per-field "none". */
function SafetySections({ card }: { card: ChildCareCard }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-16)" }}>
      <SafetyField
        heading="caregiver.card.allergies"
        value={card.allergies}
        none="caregiver.card.allergies.none"
        emphasize
      />
      <SafetyField
        heading="caregiver.card.medicalNotes"
        value={card.medicalNotes}
        none="caregiver.card.medicalNotes.none"
        emphasize
      />
      <SafetyField
        heading="caregiver.card.specialNeeds"
        value={card.specialNeeds}
        none="caregiver.card.specialNeeds.none"
      />
      <SafetyField
        heading="caregiver.card.preferences"
        value={card.preferences}
        none="caregiver.card.preferences.none"
      />
    </div>
  );
}

/**
 * One safety section. `emphasize` (allergies/medical) gets a highlighted card so a
 * life-critical flag stands out — via a token background, never colour alone (WCAG AA).
 * A blank field renders the per-field "none recorded" text, not empty space (ux).
 */
function SafetyField({
  heading,
  value,
  none,
  emphasize = false,
}: {
  heading: MessageKey;
  value: string | null;
  none: MessageKey;
  emphasize?: boolean;
}) {
  const t = useT();
  const has = value != null && value.trim().length > 0;
  return (
    <div
      className="card"
      style={
        emphasize && has
          ? { backgroundColor: "var(--pill-error-bg)", borderColor: "var(--color-error)" }
          : undefined
      }
    >
      <h2 style={{ margin: "0 0 var(--space-8)", fontSize: "16px" }}>{t(heading)}</h2>
      {has ? (
        <p style={{ margin: 0, color: "var(--color-ink)", whiteSpace: "pre-wrap" }}>{value}</p>
      ) : (
        <p style={{ margin: 0, color: "var(--color-muted)", fontStyle: "italic" }}>{t(none)}</p>
      )}
    </div>
  );
}

// --- Log activity + recent feed (AC-4) ---------------------------------------

type SavePhase = "idle" | "saving" | "saved";

function LogActivity({
  childId,
  authz,
  onReleased,
}: {
  childId: string;
  authz: AuthzFetchDeps;
  onReleased: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<ActivityNoteError | null>(null);
  const [serverError, setServerError] = useState(false);
  const [phase, setPhase] = useState<SavePhase>("idle");
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const fieldId = useId();
  const errId = `${fieldId}-err`;

  const loadFeed = useCallback(async () => {
    try {
      const out = await loadActivityFeed(childId, { apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setEntries(out.entries);
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      // A feed load fault is non-fatal to the form; leave entries as-is.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (phase === "saving") return; // single-submit guard
    setServerError(false);

    const err = validateNote(note);
    setNoteError(err);
    if (err) return;

    setPhase("saving");
    try {
      const out = await submitLogActivity(childId, note, { apiBase: apiBase(), fetch, authz });
      if (out.status === "created") {
        setNote("");
        setPhase("saved");
        setEntries((prev) => [out.entry, ...prev]);
      } else if (out.status === "forbidden") {
        // EDGE-2 — the child was released before the save; refuse + return to dashboard.
        onReleased();
      } else {
        setPhase("idle");
        setServerError(true);
      }
    } catch (e) {
      if (e instanceof AuthzRedirect) return; // session expiry redirected; stop
      setPhase("idle");
      setServerError(true);
    }
  }

  return (
    <div style={{ marginTop: "var(--space-32)" }}>
      <form className="card" onSubmit={onSubmit} noValidate>
        <h2 style={{ marginTop: 0, fontSize: "18px" }}>{t("caregiver.activity.title")}</h2>

        {serverError && (
          <p role="alert" className="field-error" style={{ marginBottom: "var(--space-12)" }}>
            {t("caregiver.activity.error.server")}
          </p>
        )}

        {phase === "saved" && (
          <p role="status" style={{ color: "var(--color-success)", marginBottom: "var(--space-12)" }}>
            <span aria-hidden="true">✅ </span>
            {t("caregiver.activity.saved")}
          </p>
        )}

        <div className="field">
          <label htmlFor={fieldId}>{t("caregiver.activity.label")}</label>
          <textarea
            id={fieldId}
            value={note}
            rows={3}
            placeholder={t("caregiver.activity.placeholder")}
            onChange={(ev) => {
              setNote(ev.target.value);
              if (noteError) setNoteError(null);
              if (phase === "saved") setPhase("idle");
            }}
            aria-invalid={noteError ? true : undefined}
            aria-describedby={noteError ? errId : undefined}
          />
          {noteError && (
            <span id={errId} role="alert" className="field-error">
              {t(noteError)}
            </span>
          )}
        </div>

        <button
          type="submit"
          className="btn-primary"
          style={{ marginTop: "var(--space-12)" }}
          disabled={phase === "saving"}
          aria-busy={phase === "saving"}
        >
          {phase === "saving" ? t("caregiver.activity.saving") : t("caregiver.activity.save")}
        </button>
      </form>

      <RecentEntries entries={entries} />
    </div>
  );
}

/** Read-only recent-entries list for this child (AC-4); calm empty state. */
function RecentEntries({ entries }: { entries: ActivityEntry[] }) {
  const t = useT();
  return (
    <div style={{ marginTop: "var(--space-24)" }}>
      <h2 style={{ fontSize: "16px", margin: "0 0 var(--space-12)" }}>
        {t("caregiver.activity.recent.heading")}
      </h2>
      {entries.length === 0 ? (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("caregiver.activity.recent.empty")}
        </p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "var(--space-8)" }}>
          {entries.map((e) => (
            <li
              key={e.id}
              className="card"
              style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}
            >
              <p style={{ margin: 0, color: "var(--color-ink)", whiteSpace: "pre-wrap" }}>{e.note}</p>
              <time
                dateTime={e.createdAt}
                style={{ color: "var(--color-muted)", fontSize: "13px" }}
              >
                {formatTime(e.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
