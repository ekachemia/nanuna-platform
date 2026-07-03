"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { useT } from "../../../../lib/i18n/locale-context";
import type { MessageKey } from "../../../../lib/i18n";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import {
  apiBase,
  buildEndAt,
  listActiveProviders,
  listActiveRooms,
  listActiveServices,
  submitCreateWalkIn,
  validateWalkInMotherId,
  validateWalkInWindow,
  type Booking,
  type Provider,
  type Room,
  type Service,
  type WalkInMotherError,
  type WalkInWindowError,
} from "../../../../lib/scheduling/walk-in";

/**
 * Walk-in create console — /console/bookings/new (us_walk_in_booking; app_map J3, role
 * reception_admin/admin). The operator slots an on-arrival walk-in for a chosen mother:
 * Mother → Service → Window (start=now, D-2/AC-4) → Provider → Room → Create.
 *
 * The active service/provider/room lists load through authzFetch on mount, so a
 * non-operator (403) is redirected to /403 before any form renders — the backend
 * RolesGuard + RLS are the authoritative enforcement; this is the UI gate. If EITHER
 * providers OR rooms come back empty, no walk-in is creatable (EDGE-2) and the form
 * surfaces the "no free resource" notice.
 *
 * Window: start is NOW (D-2/AC-4 — no lead/horizon control); duration seeds from the
 * chosen service's default_duration_min hint and is adjustable (AC-3). The client guard
 * checks ONLY end>start (EDGE-3). The §M+3.1 no-double-book race is decided in the DB;
 * a 409 loser surfaces the recoverable Resource-busy notice that states nothing was
 * created (AC-2/EDGE-1) and clears the conflicting resource so the operator picks another.
 *
 * Single-submit guarded (disabled + spinner) so a double-press can't double-create; the
 * shared DB EXCLUDE constraint is the true backstop. All copy via useT() (ka+en); tokens
 * only; childcare is never gated (AC-5 — no child field anywhere).
 */

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; services: Service[]; providers: Provider[]; rooms: Room[] };

type SubmitError =
  | null
  | "slot_unavailable"
  | "inactive_resource"
  | "invalid_mother"
  | "invalid_window"
  | "error";

export function WalkInConsole() {
  const t = useT();
  const router = useRouter();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/bookings/new",
  };

  const [load, setLoad] = useState<LoadState>({ phase: "loading" });
  const [reloadKey, setReloadKey] = useState(0);

  // Form state
  const [motherId, setMotherId] = useState("");
  const [motherError, setMotherError] = useState<WalkInMotherError>(null);
  const [serviceId, setServiceId] = useState("");
  const [durationMin, setDurationMin] = useState<string>("");
  const [windowError, setWindowError] = useState<WalkInWindowError>(null);
  const [providerId, setProviderId] = useState("");
  const [roomId, setRoomId] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError>(null);
  const [confirmed, setConfirmed] = useState<Booking | null>(null);

  const motherFieldId = useId();
  const serviceFieldId = useId();
  const durationFieldId = useId();
  const providerFieldId = useId();
  const roomFieldId = useId();

  useEffect(() => {
    let alive = true;
    setLoad({ phase: "loading" });
    (async () => {
      try {
        const deps = { apiBase: apiBase(), fetch, authz };
        const [svc, prov, rm] = await Promise.all([
          listActiveServices(deps),
          listActiveProviders(deps),
          listActiveRooms(deps),
        ]);
        if (!alive) return;
        if (svc.status !== "ok" || prov.status !== "ok" || rm.status !== "ok") {
          setLoad({ phase: "error" });
          return;
        }
        setLoad({
          phase: "ready",
          services: svc.services,
          providers: prov.providers,
          rooms: rm.rooms,
        });
      } catch (e) {
        if (e instanceof AuthzRedirect) return; // redirected to /403; stop
        if (alive) setLoad({ phase: "error" });
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const selectedService = useMemo(
    () =>
      load.phase === "ready" ? load.services.find((s) => s.id === serviceId) ?? null : null,
    [load, serviceId],
  );

  // Seed the duration control from the chosen service's hint (AC-3 — hint only).
  useEffect(() => {
    if (selectedService) setDurationMin(String(selectedService.defaultDurationMin));
  }, [selectedService]);

  if (load.phase === "loading") {
    return (
      <section aria-label={t("walkin.title")}>
        <Header t={t} />
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("walkin.loading")}
        </p>
      </section>
    );
  }

  if (load.phase === "error") {
    return (
      <section aria-label={t("walkin.title")}>
        <Header t={t} />
        <p role="alert" className="field-error">
          {t("walkin.error")}
        </p>
        <button type="button" className="btn-primary" onClick={() => setReloadKey((k) => k + 1)}>
          {t("walkin.retry")}
        </button>
      </section>
    );
  }

  // Confirmed (terminal success, D-1 — status in_progress).
  if (confirmed) {
    const svc = load.services.find((s) => s.id === confirmed.serviceId);
    const prov = load.providers.find((p) => p.id === confirmed.providerId);
    const rm = load.rooms.find((r) => r.id === confirmed.roomId);
    return (
      <section aria-label={t("walkin.confirmed.title")}>
        <div className="card" role="status" aria-live="polite">
          <h1 style={{ marginTop: 0, fontSize: "var(--space-32)" }}>
            {t("walkin.confirmed.title")}
          </h1>
          <dl>
            <dt>{t("walkin.confirmed.service")}</dt>
            <dd>{svc?.name ?? confirmed.serviceId}</dd>
            <dt>{t("walkin.confirmed.provider")}</dt>
            <dd>{prov?.name ?? confirmed.providerId}</dd>
            <dt>{t("walkin.confirmed.room")}</dt>
            <dd>{rm?.name ?? confirmed.roomId}</dd>
            <dt>{t("walkin.confirmed.status")}</dt>
            <dd>
              <span
                style={{
                  display: "inline-block",
                  padding: "var(--space-4) var(--space-12)",
                  borderRadius: "var(--radius-pill)",
                  background: "var(--color-primary-tint)",
                  color: "var(--color-primary)",
                }}
              >
                {t("walkin.confirmed.statusInProgress")}
              </span>
            </dd>
          </dl>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setConfirmed(null);
              setMotherId("");
              setServiceId("");
              setProviderId("");
              setRoomId("");
              setDurationMin("");
              setSubmitError(null);
            }}
          >
            {t("walkin.confirmed.another")}
          </button>
        </div>
      </section>
    );
  }

  const noProviders = load.providers.length === 0; // EDGE-2
  const noRooms = load.rooms.length === 0; // EDGE-2
  const noResources = noProviders || noRooms;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (load.phase !== "ready") return;
    setSubmitError(null);

    // Validate the mother id (D-3 client guard).
    const mErr = validateWalkInMotherId(motherId);
    setMotherError(mErr);
    if (mErr) return;

    // A service + provider + room must be chosen.
    if (!serviceId || !providerId || !roomId) return;

    // Window: start = now (D-2/AC-4 — no lead/horizon). Duration → endAt (AC-3).
    const nowMs = Date.now();
    const startAt = new Date(nowMs).toISOString();
    const minutes = Number(durationMin);
    const endAt = buildEndAt(nowMs, Number.isFinite(minutes) ? minutes : 0);
    const wErr = validateWalkInWindow({ startAt, endAt }, nowMs);
    setWindowError(wErr);
    if (wErr) return;

    if (submitting) return; // single-submit guard (ux UX interaction)
    setSubmitting(true);
    try {
      const out = await submitCreateWalkIn(
        { motherId: motherId.trim(), serviceId, providerId, roomId, startAt, endAt },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "created") {
        setConfirmed(out.booking);
        return;
      }
      if (out.status === "slot_unavailable") {
        // AC-2 / EDGE-1 — clear the conflicting resource so the operator picks another.
        if (out.conflictOn === "provider") setProviderId("");
        else if (out.conflictOn === "room") setRoomId("");
        setSubmitError("slot_unavailable");
      } else if (out.status === "inactive_resource") {
        setSubmitError("inactive_resource");
      } else if (out.status === "invalid_mother") {
        setSubmitError("invalid_mother");
      } else if (out.status === "invalid_window") {
        setSubmitError("invalid_window");
      } else {
        setSubmitError("error");
      }
    } catch (e2) {
      if (e2 instanceof AuthzRedirect) return; // redirected; stop
      setSubmitError("error");
    }
    setSubmitting(false);
  }

  return (
    <section aria-label={t("walkin.title")}>
      <Header t={t} />

      {/* Resource-busy notice (§M+3.1 / AC-2 / EDGE-1 — recoverable) */}
      {submitError === "slot_unavailable" && (
        <div className="card" role="alert" aria-live="assertive" style={{ marginBottom: "var(--space-16)" }}>
          <h2 style={{ marginTop: 0 }}>{t("walkin.busy.title")}</h2>
          <p>{t("walkin.busy.body")}</p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setSubmitError(null)}
          >
            {t("walkin.busy.retry")}
          </button>
        </div>
      )}

      {/* Other submit failures (inactive resource, non-mother, bad window, transport) */}
      {submitError && submitError !== "slot_unavailable" && (
        <p role="alert" aria-live="assertive" className="field-error" style={{ marginBottom: "var(--space-16)" }}>
          {t(
            submitError === "inactive_resource"
              ? "walkin.inactive"
              : submitError === "invalid_mother"
                ? "walkin.mother.error.invalid"
                : submitError === "invalid_window"
                  ? "walkin.window.error.durationInvalid"
                  : "walkin.submit.error",
          )}
        </p>
      )}

      <form className="card" onSubmit={onSubmit} noValidate>
        {/* Mother */}
        <h2 style={{ marginTop: 0 }}>{t("walkin.mother.heading")}</h2>
        <div className="field">
          <label htmlFor={motherFieldId}>{t("walkin.mother.label")}</label>
          <p style={{ color: "var(--color-muted)" }}>{t("walkin.mother.help")}</p>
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
              {t(motherError)}
            </span>
          )}
        </div>

        {/* Service — active only */}
        <div className="field">
          <label htmlFor={serviceFieldId}>{t("walkin.service.label")}</label>
          {load.services.length === 0 ? (
            <p role="status" style={{ color: "var(--color-muted)" }}>
              {t("walkin.service.empty")}
            </p>
          ) : (
            <select
              id={serviceFieldId}
              name="serviceId"
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
            >
              <option value="">{t("walkin.service.placeholder")}</option>
              {load.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Window — start = now (D-2/AC-4). Duration seeded from the hint (AC-3). */}
        <div className="field">
          <p style={{ color: "var(--color-muted)", margin: 0 }}>{t("walkin.window.starts")}</p>
          <label htmlFor={durationFieldId}>{t("walkin.duration.label")}</label>
          {selectedService && (
            <p style={{ color: "var(--color-muted)" }}>
              {t("walkin.duration.hint").replace(
                "{n}",
                String(selectedService.defaultDurationMin),
              )}
            </p>
          )}
          <input
            id={durationFieldId}
            name="durationMin"
            type="number"
            inputMode="numeric"
            min={1}
            value={durationMin}
            onChange={(e) => setDurationMin(e.target.value)}
            aria-invalid={windowError ? true : undefined}
            aria-describedby={windowError ? `${durationFieldId}-err` : undefined}
          />
          {windowError && (
            <span id={`${durationFieldId}-err`} role="alert" className="field-error">
              {t(windowError)}
            </span>
          )}
        </div>

        {/* Provider — active only; EDGE-2 none-free notice */}
        <div className="field">
          <label htmlFor={providerFieldId}>{t("walkin.provider.label")}</label>
          {noProviders ? (
            <p role="status" style={{ color: "var(--color-muted)" }}>
              {t("walkin.availability.noProviders")}
            </p>
          ) : (
            <select
              id={providerFieldId}
              name="providerId"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
            >
              <option value="">{t("walkin.provider.placeholder")}</option>
              {load.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Room — active only; EDGE-2 none-free notice */}
        <div className="field">
          <label htmlFor={roomFieldId}>{t("walkin.room.label")}</label>
          {noRooms ? (
            <p role="status" style={{ color: "var(--color-muted)" }}>
              {t("walkin.availability.noRooms")}
            </p>
          ) : (
            <select
              id={roomFieldId}
              name="roomId"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
            >
              <option value="">{t("walkin.room.placeholder")}</option>
              {load.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: "flex", gap: "var(--space-16)", marginTop: "var(--space-24)" }}>
          <button type="button" className="btn-secondary" onClick={() => router.push("/console/today")}>
            {t("walkin.cancel")}
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={submitting || noResources || load.services.length === 0}
            aria-busy={submitting}
          >
            {submitting ? t("walkin.submitting") : t("walkin.submit")}
          </button>
        </div>
      </form>
    </section>
  );
}

function Header({ t }: { t: (key: MessageKey) => string }) {
  return (
    <header style={{ marginBottom: "var(--space-24)" }}>
      <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("walkin.title")}</h1>
      <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
        {t("walkin.subtitle")}
      </p>
    </header>
  );
}
