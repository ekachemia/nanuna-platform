"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../lib/i18n";
import { useT } from "../../../lib/i18n/locale-context";
import {
  apiBase,
  buildEndAt,
  formatGel,
  listActiveProviders,
  listActiveRooms,
  listActiveServices,
  submitCreateBooking,
  validateBookingWindow,
  type Provider,
  type Room,
  type Service,
} from "../../../lib/scheduling/bookings";

/**
 * Mother self-service booking flow (us_book_appointment; /app/book, Journey J2).
 * Role: mother (auth + verified) — reads/writes route through authzFetch so a denial
 * (401/403) redirects and no data is painted (§3, AC-6; backend RolesGuard + RLS are
 * the real enforcement).
 *
 * The flow is a linear multi-step: browse (AC-1) → slot picker → duration adjust
 * (AC-3, §5 variable duration) → review & confirm → confirmed (AC-1) OR slot-
 * unavailable notice (AC-2 / EDGE-1 — recoverable, states nothing was booked). The
 * §M+3.1 no-double-book race is decided server-side; the 409 loser lands on the
 * recoverable notice. Childcare is optional (AC-5): the flow never gates on a child.
 *
 * Required UI states, all reachable: loading (services + resources), empty (no active
 * services / no resources), error (with retry) at every fetch, and success. Copy via
 * useT() (ka+en); Coral Crush tokens only; a11y: labelled controls, keyboard-operable
 * pickers, aria-live announce on confirm outcome, text (not colour) for state.
 */

// ---- flow state --------------------------------------------------------------

type ServicesState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; services: Service[] };

type ResourcesState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; providers: Provider[]; rooms: Room[] };

type Step = "browse" | "slot" | "duration" | "review" | "confirmed";

/** A datetime-local value (no timezone) the mother picks in the slot step. */
interface Selection {
  service: Service;
  providerId: string;
  roomId: string;
  startLocal: string; // <input type="datetime-local"> value
  durationMin: string; // free text, seeded from the service hint (AC-3)
}

/** The confirm-time recoverable failure (AC-2 / EDGE-1 / EDGE-2 / AC-4). */
type ConfirmNotice = "slot_unavailable" | "inactive_resource" | "out_of_horizon" | null;

export function BookFlow() {
  const t = useT();

  const authz: AuthzFetchDeps = useMemo(
    () => ({
      fetch,
      redirect: (target) => window.location.assign(target),
      currentPath: "/app/book",
    }),
    [],
  );
  const deps = useMemo(() => ({ apiBase: apiBase(), fetch, authz }), [authz]);

  const [services, setServices] = useState<ServicesState>({ phase: "loading" });
  const [resources, setResources] = useState<ResourcesState>({ phase: "loading" });
  const [step, setStep] = useState<Step>("browse");
  const [sel, setSel] = useState<Selection | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState(false); // transport fault at confirm
  const [notice, setNotice] = useState<ConfirmNotice>(null);
  const [windowError, setWindowError] = useState<MessageKey | null>(null);

  // -- Step 1 data: active services (AC-1) -----------------------------------
  const loadServices = useCallback(async () => {
    setServices({ phase: "loading" });
    try {
      const out = await listActiveServices(deps);
      if (out.status === "ok") setServices({ phase: "ready", services: out.services });
      else setServices({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setServices({ phase: "error" });
    }
  }, [deps]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  // -- Step 2 data: active providers + rooms (loaded when a service is picked) --
  const loadResources = useCallback(async () => {
    setResources({ phase: "loading" });
    try {
      const [p, r] = await Promise.all([listActiveProviders(deps), listActiveRooms(deps)]);
      if (p.status === "ok" && r.status === "ok")
        setResources({ phase: "ready", providers: p.providers, rooms: r.rooms });
      else setResources({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setResources({ phase: "error" });
    }
  }, [deps]);

  const pickService = useCallback(
    (service: Service) => {
      setSel({
        service,
        providerId: "",
        roomId: "",
        startLocal: "",
        durationMin: String(service.defaultDurationMin), // seed from hint (AC-3 / §5)
      });
      setStep("slot");
      void loadResources();
    },
    [loadResources],
  );

  // -- Derived window (AC-3) --------------------------------------------------
  const startIso = sel?.startLocal ? new Date(sel.startLocal).toISOString() : "";
  const endIso =
    startIso && sel ? buildEndAt(startIso, Number(sel.durationMin)) : "";

  // -- Confirm (the golden race, AC-1 / AC-2) --------------------------------
  const confirm = useCallback(async () => {
    if (!sel || !startIso || !endIso) return;
    setConfirmError(false);
    setNotice(null);
    setConfirming(true);
    try {
      const out = await submitCreateBooking(
        {
          serviceId: sel.service.id,
          providerId: sel.providerId,
          roomId: sel.roomId,
          startAt: startIso,
          endAt: endIso,
        },
        deps,
      );
      if (out.status === "booked") {
        setStep("confirmed");
      } else if (out.status === "slot_unavailable") {
        setNotice("slot_unavailable"); // AC-2 / EDGE-1 — recoverable
      } else if (out.status === "inactive_resource") {
        setNotice("inactive_resource"); // EDGE-2
      } else if (out.status === "out_of_horizon" || out.status === "invalid_window") {
        setNotice("out_of_horizon"); // AC-4 (time elapsed) / EDGE-3 backstop
      } else {
        setConfirmError(true);
      }
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setConfirmError(true);
    } finally {
      setConfirming(false);
    }
  }, [sel, startIso, endIso, deps]);

  // Recover from the slot-unavailable / inactive / horizon notice → back to slot,
  // keeping the service so the mother re-picks a resource/time (UX-D3, date retained).
  const pickAnotherSlot = useCallback(() => {
    setNotice(null);
    setStep("slot");
    void loadResources();
  }, [loadResources]);

  const startOver = useCallback(() => {
    setSel(null);
    setNotice(null);
    setConfirmError(false);
    setStep("browse");
    void loadServices();
  }, [loadServices]);

  // ---- render --------------------------------------------------------------

  return (
    <section aria-label={t("book.browse.title")}>
      {step === "browse" && (
        <BrowseStep state={services} onRetry={loadServices} onPick={pickService} />
      )}

      {step === "slot" && sel && (
        <SlotStep
          sel={sel}
          setSel={setSel}
          resources={resources}
          onRetry={loadResources}
          onBack={() => setStep("browse")}
          onContinue={() => {
            const err = validateBookingWindow({ startAt: startIso, endAt: endIso });
            if (err) {
              setWindowError(err);
              return;
            }
            setWindowError(null);
            setStep("duration");
          }}
          windowError={windowError}
        />
      )}

      {step === "duration" && sel && (
        <DurationStep
          sel={sel}
          setSel={setSel}
          windowLabel={windowLabel(startIso, endIso)}
          windowError={windowError}
          onBack={() => setStep("slot")}
          onReview={() => {
            const err = validateBookingWindow({ startAt: startIso, endAt: endIso });
            if (err) {
              setWindowError(err);
              return;
            }
            setWindowError(null);
            setStep("review");
          }}
        />
      )}

      {step === "review" && sel && (
        <ReviewStep
          sel={sel}
          windowLabel={windowLabel(startIso, endIso)}
          confirming={confirming}
          confirmError={confirmError}
          notice={notice}
          onConfirm={confirm}
          onEdit={() => setStep("slot")}
          onPickAnotherSlot={pickAnotherSlot}
        />
      )}

      {step === "confirmed" && sel && (
        <ConfirmedStep sel={sel} windowLabel={windowLabel(startIso, endIso)} onAnother={startOver} />
      )}
    </section>
  );
}

// ---- helpers -----------------------------------------------------------------

/** A human window read-out "[start – end]" from two ISO strings. Empty when unset. */
function windowLabel(startIso: string, endIso: string): string {
  if (!startIso || !endIso) return "";
  return `${startIso} – ${endIso}`;
}

// ---- step components ---------------------------------------------------------

function BrowseStep({
  state,
  onRetry,
  onPick,
}: {
  state: ServicesState;
  onRetry: () => void;
  onPick: (s: Service) => void;
}) {
  const t = useT();
  return (
    <div>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ margin: 0 }}>{t("book.browse.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("book.browse.subtitle")}
        </p>
      </header>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("book.browse.loading")}
        </p>
      )}

      {state.phase === "error" && (
        <ErrorPanel message={t("book.browse.error")} retry={t("book.browse.retry")} onRetry={onRetry} />
      )}

      {state.phase === "ready" && state.services.length === 0 && (
        <p role="status" className="card" style={{ textAlign: "center", color: "var(--color-body)" }}>
          {t("book.browse.empty")}
        </p>
      )}

      {state.phase === "ready" && state.services.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "var(--space-12)" }}>
          {state.services.map((s) => (
            <li key={s.id} className="card">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "var(--space-16)",
                }}
              >
                <div>
                  <strong style={{ display: "block", color: "var(--color-ink)" }}>{s.name}</strong>
                  <span className="field-hint" style={{ display: "block" }}>
                    {t("book.browse.durationHint").replace("{n}", String(s.defaultDurationMin))}
                  </span>
                  <span style={{ display: "block", color: "var(--color-ink)", marginTop: "var(--space-4)" }}>
                    {formatGel(s.priceGel)}{" "}
                    <span className="field-hint">{t("book.browse.vatIncl")}</span>
                  </span>
                </div>
                <button type="button" className="btn-primary" onClick={() => onPick(s)}>
                  {t("book.browse.select")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SlotStep({
  sel,
  setSel,
  resources,
  onRetry,
  onBack,
  onContinue,
  windowError,
}: {
  sel: Selection;
  setSel: (s: Selection) => void;
  resources: ResourcesState;
  onRetry: () => void;
  onBack: () => void;
  onContinue: () => void;
  windowError: MessageKey | null;
}) {
  const t = useT();
  const ready = resources.phase === "ready";
  const noResources =
    ready && (resources.providers.length === 0 || resources.rooms.length === 0);
  const canContinue =
    ready && !noResources && Boolean(sel.startLocal && sel.providerId && sel.roomId);

  return (
    <div>
      <header style={{ marginBottom: "var(--space-16)" }}>
        <h1 style={{ margin: 0 }}>{t("book.slot.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {sel.service.name}
        </p>
        <p className="field-hint" style={{ margin: "var(--space-4) 0 0" }}>
          {t("book.slot.horizonHelper")}
        </p>
      </header>

      {resources.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("book.slot.loading")}
        </p>
      )}

      {resources.phase === "error" && (
        <ErrorPanel message={t("book.slot.error")} retry={t("book.slot.retry")} onRetry={onRetry} />
      )}

      {noResources && (
        <p role="status" className="card" style={{ textAlign: "center", color: "var(--color-body)" }}>
          {t("book.slot.noResources")}
        </p>
      )}

      {ready && !noResources && (
        <div style={{ display: "grid", gap: "var(--space-16)" }}>
          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("book.slot.start.label")}</span>
            <input
              type="datetime-local"
              value={sel.startLocal}
              onChange={(e) => setSel({ ...sel, startLocal: e.target.value })}
            />
          </label>

          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("book.slot.provider.label")}</span>
            <select
              value={sel.providerId}
              onChange={(e) => setSel({ ...sel, providerId: e.target.value })}
            >
              <option value="">{t("book.slot.provider.placeholder")}</option>
              {resources.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("book.slot.room.label")}</span>
            <select value={sel.roomId} onChange={(e) => setSel({ ...sel, roomId: e.target.value })}>
              <option value="">{t("book.slot.room.placeholder")}</option>
              {resources.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>

          {windowError && (
            <p role="alert" style={{ color: "var(--color-error)", margin: 0 }}>
              {t(windowError)}
            </p>
          )}
        </div>
      )}

      <footer style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
        <button type="button" className="btn-secondary" onClick={onBack}>
          {t("book.slot.back")}
        </button>
        <button type="button" className="btn-primary" onClick={onContinue} disabled={!canContinue}>
          {t("book.slot.continue")}
        </button>
      </footer>
    </div>
  );
}

function DurationStep({
  sel,
  setSel,
  windowLabel,
  windowError,
  onBack,
  onReview,
}: {
  sel: Selection;
  setSel: (s: Selection) => void;
  windowLabel: string;
  windowError: MessageKey | null;
  onBack: () => void;
  onReview: () => void;
}) {
  const t = useT();
  return (
    <div>
      <header style={{ marginBottom: "var(--space-16)" }}>
        <h1 style={{ margin: 0 }}>{t("book.duration.title")}</h1>
        <p className="field-hint" style={{ margin: "var(--space-4) 0 0" }}>
          {t("book.duration.hint").replace("{n}", String(sel.service.defaultDurationMin))}
        </p>
      </header>

      <label style={{ display: "grid", gap: "var(--space-4)" }}>
        <span>{t("book.duration.label")}</span>
        <input
          type="number"
          min={1}
          value={sel.durationMin}
          onChange={(e) => setSel({ ...sel, durationMin: e.target.value })}
        />
      </label>

      <p style={{ color: "var(--color-body)", marginTop: "var(--space-12)" }}>
        {t("book.duration.window").replace("{window}", windowLabel)}
      </p>

      {windowError && (
        <p role="alert" style={{ color: "var(--color-error)", margin: 0 }}>
          {t(windowError)}
        </p>
      )}

      <footer style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
        <button type="button" className="btn-secondary" onClick={onBack}>
          {t("book.duration.back")}
        </button>
        <button type="button" className="btn-primary" onClick={onReview}>
          {t("book.duration.review")}
        </button>
      </footer>
    </div>
  );
}

function ReviewStep({
  sel,
  windowLabel,
  confirming,
  confirmError,
  notice,
  onConfirm,
  onEdit,
  onPickAnotherSlot,
}: {
  sel: Selection;
  windowLabel: string;
  confirming: boolean;
  confirmError: boolean;
  notice: ConfirmNotice;
  onConfirm: () => void;
  onEdit: () => void;
  onPickAnotherSlot: () => void;
}) {
  const t = useT();

  // The recoverable slot-unavailable / inactive / horizon notice (AC-2 / EDGE-1/2, AC-4).
  if (notice) {
    const bodyKey: MessageKey =
      notice === "inactive_resource"
        ? "book.unavailable.inactive"
        : notice === "out_of_horizon"
          ? "book.unavailable.horizon"
          : "book.unavailable.body";
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="card"
        style={{ borderColor: "var(--color-error)" }}
      >
        <h1 style={{ margin: "0 0 var(--space-8)", color: "var(--color-ink)" }}>
          {t("book.unavailable.title")}
        </h1>
        <p style={{ color: "var(--color-body)", marginTop: 0 }}>{t(bodyKey)}</p>
        <button type="button" className="btn-primary" onClick={onPickAnotherSlot}>
          {t("book.unavailable.retry")}
        </button>
      </div>
    );
  }

  return (
    <div>
      <header style={{ marginBottom: "var(--space-16)" }}>
        <h1 style={{ margin: 0 }}>{t("book.review.title")}</h1>
      </header>

      <dl className="card" style={{ display: "grid", gap: "var(--space-8)", margin: 0 }}>
        <Row label={t("book.review.service")} value={sel.service.name} />
        <Row label={t("book.review.window")} value={windowLabel} />
        <Row
          label={t("book.review.price")}
          value={`${formatGel(sel.service.priceGel)} · ${t("book.review.vatIncl")}`}
        />
      </dl>

      {confirmError && (
        <div role="alert" style={{ marginTop: "var(--space-12)" }}>
          <p style={{ color: "var(--color-error)", margin: "0 0 var(--space-8)" }}>
            {t("book.review.error.server")}
          </p>
        </div>
      )}

      <footer style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
        <button type="button" className="btn-secondary" onClick={onEdit} disabled={confirming}>
          {t("book.review.edit")}
        </button>
        <button type="button" className="btn-primary" onClick={onConfirm} disabled={confirming}>
          {confirming ? t("book.review.confirming") : t("book.review.confirm")}
        </button>
      </footer>
    </div>
  );
}

function ConfirmedStep({
  sel,
  windowLabel,
  onAnother,
}: {
  sel: Selection;
  windowLabel: string;
  onAnother: () => void;
}) {
  const t = useT();
  return (
    <div className="card" role="status" aria-live="polite">
      <p style={{ margin: 0 }} aria-hidden="true">
        <span aria-hidden="true">✓</span>
      </p>
      <h1 style={{ margin: "0 0 var(--space-8)", color: "var(--color-ink)" }}>
        {t("book.confirmed.title")}
      </h1>
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {t("book.confirmed.announce")}
      </span>
      <dl style={{ display: "grid", gap: "var(--space-8)", margin: "0 0 var(--space-16)" }}>
        <Row label={t("book.review.service")} value={sel.service.name} />
        <Row label={t("book.review.window")} value={windowLabel} />
        <Row label={t("book.review.price")} value={formatGel(sel.service.priceGel)} />
      </dl>
      <p style={{ color: "var(--color-muted)", marginTop: 0 }}>{t("book.confirmed.emailNote")}</p>
      <div style={{ display: "flex", gap: "var(--space-12)" }}>
        <Link href="/app/bookings" className="btn-primary">
          {t("book.confirmed.viewBookings")}
        </Link>
        <button type="button" className="btn-secondary" onClick={onAnother}>
          {t("book.confirmed.another")}
        </button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "var(--space-16)" }}>
      <dt style={{ color: "var(--color-muted)" }}>{label}</dt>
      <dd style={{ margin: 0, color: "var(--color-ink)", fontWeight: 600 }}>{value}</dd>
    </div>
  );
}

function ErrorPanel({
  message,
  retry,
  onRetry,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      style={{
        padding: "var(--space-16)",
        borderRadius: "var(--radius-md)",
        backgroundColor: "var(--pill-error-bg)",
        color: "var(--color-error)",
      }}
    >
      <p style={{ margin: "0 0 var(--space-12)", color: "var(--color-error)" }}>{message}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>
        {retry}
      </button>
    </div>
  );
}
