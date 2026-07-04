"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../../lib/i18n";
import { useT } from "../../../../lib/i18n/locale-context";
import {
  apiBase,
  listActiveProviders,
  listActiveRooms,
  listOwnBookings,
  buildEndAt,
  validateBookingWindow,
  type Booking,
  type Provider,
  type Room,
} from "../../../../lib/scheduling/bookings";
import {
  formatFee,
  isFreeCancellation,
  submitCancelBooking,
  submitMarkNoShow,
  submitRescheduleBooking,
  submitReverseNoShow,
} from "../../../../lib/scheduling/booking-lifecycle";

/**
 * Booking detail — the J4 hub for cancel / reschedule / no-show (us_cancel_reschedule).
 *
 * Role-aware via `variant`: the mother route (/app/bookings/:id) passes "mother" (she acts
 * only on her own booking — AC-6, RLS on the server; her own-list is the data source, since
 * the merged backend exposes no GET /:id). The operator "console" variant adds no-show +
 * reverse-no-show (AC-3, EDGE-5) — those are operator-only on the backend too. All reads/writes
 * route through authzFetch so a denial redirects and no booking data is painted.
 *
 * Required UI states, all reachable: loading, not-found (EDGE-4-adjacent / wrong owner → the
 * mother list simply won't contain it), error+retry, and the populated detail. Cancel surfaces
 * the 24h free/fee OUTCOME BEFORE confirming (UX-D2, AC-1/AC-2); reschedule re-checks §M+3.1 and
 * recovers the 409 collision keeping the original UNCHANGED (EDGE-1); EDGE-3 re-cancel shows
 * "already cancelled" (no second fee). Copy via useT() (ka+en); Coral Crush tokens only; a11y:
 * focus-trapped dialogs, aria-live on outcomes, status conveyed by text not colour.
 */

export type DetailVariant = "mother" | "operator";

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "not_found" }
  | { phase: "ready"; booking: Booking };

/** The active modal on top of the detail. */
type Modal = "none" | "cancel" | "reschedule" | "no_show" | "reverse";

/** A recorded-fee notice after a late cancel (AC-2) or no-show (AC-3). */
type FeeNotice = { fee: number | null } | null;

const STATUS_LABEL: Record<Booking["status"], MessageKey> = {
  booked: "bookings.status.booked",
  in_progress: "bookings.status.in_progress",
  done: "bookings.status.done",
  cancelled: "bookings.status.cancelled",
  no_show: "bookings.status.no_show",
};

export function BookingDetail({
  bookingId,
  variant = "mother",
}: {
  bookingId: string;
  variant?: DetailVariant;
}) {
  const t = useT();

  const authz: AuthzFetchDeps = useMemo(
    () => ({
      fetch,
      redirect: (target) => window.location.assign(target),
      currentPath: `/app/bookings/${bookingId}`,
    }),
    [bookingId],
  );
  const deps = useMemo(() => ({ apiBase: apiBase(), fetch, authz }), [authz]);

  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const [modal, setModal] = useState<Modal>("none");
  const [feeNotice, setFeeNotice] = useState<FeeNotice>(null);
  const [flash, setFlash] = useState<MessageKey | null>(null);

  // The merged backend has no GET /:id, so the mother's own-list is the detail source
  // (AC-6 — her session scopes it; a booking she doesn't own is simply absent → not_found).
  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await listOwnBookings(deps);
      if (out.status !== "ok") {
        setState({ phase: "error" });
        return;
      }
      const booking = out.bookings.find((b) => b.id === bookingId);
      setState(booking ? { phase: "ready", booking } : { phase: "not_found" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
  }, [deps, bookingId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onActionResult = useCallback(
    (next: Booking, fee: number | null, flashKey: MessageKey) => {
      setState({ phase: "ready", booking: next });
      setModal("none");
      setFlash(flashKey);
      if (fee != null) setFeeNotice({ fee });
    },
    [],
  );

  if (state.phase === "loading") {
    return (
      <Shell title={t("cr.detail.title")}>
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("cr.detail.loading")}
        </p>
      </Shell>
    );
  }

  if (state.phase === "error") {
    return (
      <Shell title={t("cr.detail.title")}>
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
            {t("cr.detail.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("cr.detail.retry")}
          </button>
        </div>
      </Shell>
    );
  }

  if (state.phase === "not_found") {
    return (
      <Shell title={t("cr.detail.title")}>
        <div role="status" className="card" style={{ textAlign: "center", color: "var(--color-body)" }}>
          <p style={{ marginBottom: "var(--space-16)" }}>{t("cr.detail.notFound")}</p>
          <Link href="/app/bookings" className="btn-secondary">
            {t("cr.detail.back")}
          </Link>
        </div>
      </Shell>
    );
  }

  const booking = state.booking;
  const isBooked = booking.status === "booked";
  const isNoShow = booking.status === "no_show";
  // EDGE-4 — in_progress / done are managed at the visit, not the calendar.
  const isLocked = booking.status === "in_progress" || booking.status === "done";
  const free = isFreeCancellation(booking.startAt);
  const feeText = formatFee(booking.cancellationFeeGel);

  return (
    <Shell title={t("cr.detail.title")}>
      {/* aria-live outcome flash (cancel/reschedule/no-show/reverse results) */}
      <div role="status" aria-live="polite" style={srOnly}>
        {flash ? t(flash) : ""}
      </div>

      <dl className="card" style={{ display: "grid", gap: "var(--space-8)", margin: 0 }}>
        <Row label={t("cr.detail.field.window")}>
          <time dateTime={booking.startAt}>{booking.startAt}</time>
          {" – "}
          <time dateTime={booking.endAt}>{booking.endAt}</time>
        </Row>
        <Row label={t("cr.detail.field.status")}>
          <span className="pill">{t(STATUS_LABEL[booking.status])}</span>
        </Row>
        {feeText && <Row label={t("cr.detail.field.fee")}>{feeText}</Row>}
      </dl>

      {/* 24h rule hint next to Cancel (text, not colour — AC-1/AC-2) */}
      {isBooked && (
        <p
          className="field-hint"
          style={{ marginTop: "var(--space-12)" }}
          data-testid="cr-24h-hint"
        >
          {free ? t("cr.hint.free") : t("cr.hint.fee")}
        </p>
      )}

      {isLocked && (
        <p role="note" style={{ marginTop: "var(--space-12)", color: "var(--color-body)" }}>
          {t("cr.locked.note")}
        </p>
      )}

      {/* Actions — state- and role-gated */}
      <footer style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
        {isBooked && (
          <>
            <button type="button" className="btn-secondary" onClick={() => setModal("cancel")}>
              {t("cr.action.cancel")}
            </button>
            <button type="button" className="btn-primary" onClick={() => setModal("reschedule")}>
              {t("cr.action.reschedule")}
            </button>
            {variant === "operator" && (
              <button type="button" className="btn-secondary" onClick={() => setModal("no_show")}>
                {t("cr.action.noShow")}
              </button>
            )}
          </>
        )}
        {variant === "operator" && isNoShow && (
          <button type="button" className="btn-secondary" onClick={() => setModal("reverse")}>
            {t("cr.action.reverseNoShow")}
          </button>
        )}
        <Link href="/app/bookings" className="btn-secondary">
          {t("cr.detail.back")}
        </Link>
      </footer>

      {feeNotice && <FeeNotice fee={feeNotice.fee} onDismiss={() => setFeeNotice(null)} />}

      {modal === "cancel" && (
        <CancelDialog
          booking={booking}
          free={free}
          deps={deps}
          onClose={() => setModal("none")}
          onDone={(next, fee) => onActionResult(next, fee, "cr.cancel.done")}
          onAlreadyCancelled={() =>
            // EDGE-3 — reconcile the detail to cancelled in place (no reload/loading flip,
            // so the dialog's "already cancelled" notice stays visible); no second fee.
            setState((prev) =>
              prev.phase === "ready"
                ? { phase: "ready", booking: { ...prev.booking, status: "cancelled" } }
                : prev,
            )
          }
        />
      )}

      {modal === "reschedule" && (
        <RescheduleDialog
          booking={booking}
          deps={deps}
          onClose={() => setModal("none")}
          onDone={(next) => onActionResult(next, null, "cr.res.done")}
        />
      )}

      {modal === "no_show" && (
        <NoShowDialog
          booking={booking}
          deps={deps}
          onClose={() => setModal("none")}
          onDone={(next, fee) => onActionResult(next, fee, "cr.noShow.done")}
        />
      )}

      {modal === "reverse" && (
        <ReverseDialog
          booking={booking}
          deps={deps}
          onClose={() => setModal("none")}
          onDone={(next) => onActionResult(next, null, "cr.reverse.done")}
        />
      )}
    </Shell>
  );
}

// ---- Cancel confirmation dialog (AC-1 / AC-2 / EDGE-2 / EDGE-3 / EDGE-4) -----

function CancelDialog({
  booking,
  free,
  deps,
  onClose,
  onDone,
  onAlreadyCancelled,
}: {
  booking: Booking;
  free: boolean;
  deps: DepsArg;
  onClose: () => void;
  onDone: (next: Booking, fee: number | null) => void;
  onAlreadyCancelled: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [info, setInfo] = useState<MessageKey | null>(null);

  const confirm = useCallback(async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const out = await submitCancelBooking(booking.id, deps);
      if (out.status === "cancelled") {
        onDone(
          { ...booking, status: "cancelled", cancellationFeeGel: out.cancellationFeeGel },
          out.cancellationFeeGel,
        );
      } else if (out.status === "already_cancelled") {
        // EDGE-3 — benign no-op; report it (no second fee), reconcile the detail in place.
        setInfo("cr.cancel.alreadyCancelled");
        onAlreadyCancelled();
      } else if (out.status === "invalid_state") {
        setError("cr.cancel.invalidState"); // EDGE-4
      } else if (out.status === "not_found") {
        setError("cr.detail.notFound");
      } else {
        setError("cr.cancel.error");
      }
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("cr.cancel.error");
    } finally {
      setBusy(false);
    }
  }, [booking, deps, onDone, onAlreadyCancelled]);

  return (
    <Dialog titleKey="cr.cancel.title" onClose={onClose}>
      {/* AC-1/AC-2 — the outcome is stated (text, not colour) BEFORE confirming (UX-D2). */}
      <p style={{ color: "var(--color-body)", marginTop: 0 }} data-testid="cr-cancel-outcome">
        {free ? t("cr.cancel.body.free") : t("cr.cancel.body.fee")}
      </p>

      {info && (
        <p role="status" style={{ color: "var(--color-body)" }}>
          {t(info)}
        </p>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--color-error)" }}>
          {t(error)}
        </p>
      )}

      <DialogFooter>
        {/* Default focus is the safe option (Keep booking). */}
        <button type="button" className="btn-secondary" onClick={onClose} autoFocus disabled={busy}>
          {t("cr.cancel.keep")}
        </button>
        <button type="button" className="btn-primary" onClick={confirm} disabled={busy}>
          {busy ? t("cr.cancel.confirming") : t("cr.cancel.confirm")}
        </button>
      </DialogFooter>
    </Dialog>
  );
}

// ---- Reschedule slot picker (AC-4 / AC-5 / EDGE-1) --------------------------

function RescheduleDialog({
  booking,
  deps,
  onClose,
  onDone,
}: {
  booking: Booking;
  deps: DepsArg;
  onClose: () => void;
  onDone: (next: Booking) => void;
}) {
  const t = useT();

  const [resources, setResources] = useState<
    | { phase: "loading" }
    | { phase: "error" }
    | { phase: "ready"; providers: Provider[]; rooms: Room[] }
  >({ phase: "loading" });

  const [startLocal, setStartLocal] = useState("");
  const [providerId, setProviderId] = useState(""); // "" = keep current
  const [roomId, setRoomId] = useState(""); // "" = keep current
  // Seed the duration from the current window so the default reschedule keeps the length.
  const [durationMin, setDurationMin] = useState(() =>
    String(Math.max(1, Math.round((Date.parse(booking.endAt) - Date.parse(booking.startAt)) / 60000))),
  );
  const [windowError, setWindowError] = useState<MessageKey | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null); // 409/horizon/state recoverable
  const [busy, setBusy] = useState(false);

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

  useEffect(() => {
    void loadResources();
  }, [loadResources]);

  const startIso = startLocal ? new Date(startLocal).toISOString() : "";
  const endIso = startIso ? buildEndAt(startIso, Number(durationMin)) : "";
  const canConfirm = resources.phase === "ready" && Boolean(startLocal) && !busy;

  const confirm = useCallback(async () => {
    setNotice(null);
    // Client-side fast guard (AC-5 horizon/lead + end>start) — server re-validates (D-3).
    const err = validateBookingWindow({ startAt: startIso, endAt: endIso });
    if (err) {
      setWindowError(err);
      return;
    }
    setWindowError(null);
    setBusy(true);
    try {
      const out = await submitRescheduleBooking(
        booking.id,
        {
          startAt: startIso,
          endAt: endIso,
          ...(providerId ? { providerId } : {}),
          ...(roomId ? { roomId } : {}),
        },
        deps,
      );
      if (out.status === "rescheduled") {
        onDone(out.booking);
      } else if (out.status === "slot_unavailable") {
        setNotice("cr.res.unavailable"); // EDGE-1 — original UNCHANGED, recover by re-picking
      } else if (out.status === "out_of_horizon") {
        setNotice("cr.res.horizon"); // AC-5
      } else if (out.status === "invalid_window") {
        setNotice("cr.res.invalidWindow");
      } else if (out.status === "invalid_state") {
        setNotice("cr.res.invalidState"); // EDGE-4
      } else if (out.status === "not_found") {
        setNotice("cr.detail.notFound");
      } else {
        setNotice("cr.res.serverError");
      }
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setNotice("cr.res.serverError");
    } finally {
      setBusy(false);
    }
  }, [booking.id, startIso, endIso, providerId, roomId, deps, onDone]);

  return (
    <Dialog titleKey="cr.res.title" onClose={onClose}>
      <p className="field-hint" style={{ marginTop: 0 }}>
        {t("cr.res.horizonHelper")}
      </p>

      {resources.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("cr.res.loading")}
        </p>
      )}

      {resources.phase === "error" && (
        <div role="alert">
          <p style={{ color: "var(--color-error)", margin: "0 0 var(--space-8)" }}>
            {t("cr.res.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void loadResources()}>
            {t("cr.detail.retry")}
          </button>
        </div>
      )}

      {resources.phase === "ready" && (
        <div style={{ display: "grid", gap: "var(--space-16)" }}>
          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("cr.res.start.label")}</span>
            <input
              type="datetime-local"
              value={startLocal}
              onChange={(e) => setStartLocal(e.target.value)}
            />
          </label>

          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("cr.res.provider.label")}</span>
            <select value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              <option value="">{t("cr.res.provider.keep")}</option>
              {resources.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("cr.res.room.label")}</span>
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">{t("cr.res.room.keep")}</option>
              {resources.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "grid", gap: "var(--space-4)" }}>
            <span>{t("cr.res.duration.label")}</span>
            <input
              type="number"
              min={1}
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
            />
          </label>

          {windowError && (
            <p role="alert" style={{ color: "var(--color-error)", margin: 0 }}>
              {t(windowError)}
            </p>
          )}
        </div>
      )}

      {/* Recoverable notice (EDGE-1 409 / AC-5 horizon / state) — original unchanged. */}
      {notice && (
        <p role="alert" aria-live="assertive" style={{ color: "var(--color-error)", marginTop: "var(--space-12)" }}>
          {t(notice)}
        </p>
      )}

      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
          {t("cr.res.back")}
        </button>
        <button type="button" className="btn-primary" onClick={confirm} disabled={!canConfirm}>
          {busy ? t("cr.res.confirming") : t("cr.res.confirm")}
        </button>
      </DialogFooter>
    </Dialog>
  );
}

// ---- No-show confirmation (AC-3 — operator) --------------------------------

function NoShowDialog({
  booking,
  deps,
  onClose,
  onDone,
}: {
  booking: Booking;
  deps: DepsArg;
  onClose: () => void;
  onDone: (next: Booking, fee: number | null) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const confirm = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await submitMarkNoShow(booking.id, deps);
      if (out.status === "no_show") {
        onDone(
          { ...booking, status: "no_show", cancellationFeeGel: out.cancellationFeeGel },
          out.cancellationFeeGel,
        );
      } else if (out.status === "not_passed") {
        setError("cr.noShow.notPassed");
      } else if (out.status === "invalid_state") {
        setError("cr.noShow.invalidState");
      } else if (out.status === "not_found") {
        setError("cr.detail.notFound");
      } else {
        setError("cr.noShow.error");
      }
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("cr.noShow.error");
    } finally {
      setBusy(false);
    }
  }, [booking, deps, onDone]);

  return (
    <Dialog titleKey="cr.noShow.title" onClose={onClose}>
      <p style={{ color: "var(--color-body)", marginTop: 0 }}>{t("cr.noShow.body")}</p>
      {error && (
        <p role="alert" style={{ color: "var(--color-error)" }}>
          {t(error)}
        </p>
      )}
      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose} autoFocus disabled={busy}>
          {t("cr.noShow.keep")}
        </button>
        <button type="button" className="btn-primary" onClick={confirm} disabled={busy}>
          {busy ? t("cr.noShow.confirming") : t("cr.noShow.confirm")}
        </button>
      </DialogFooter>
    </Dialog>
  );
}

// ---- Reverse no-show (EDGE-5 — operator) -----------------------------------

function ReverseDialog({
  booking,
  deps,
  onClose,
  onDone,
}: {
  booking: Booking;
  deps: DepsArg;
  onClose: () => void;
  onDone: (next: Booking) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const confirm = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await submitReverseNoShow(booking.id, deps);
      if (out.status === "booked") {
        onDone({ ...booking, status: "booked", cancellationFeeGel: null });
      } else if (out.status === "invalid_state") {
        setError("cr.reverse.invalidState");
      } else if (out.status === "not_found") {
        setError("cr.detail.notFound");
      } else {
        setError("cr.reverse.error");
      }
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setError("cr.reverse.error");
    } finally {
      setBusy(false);
    }
  }, [booking, deps, onDone]);

  return (
    <Dialog titleKey="cr.reverse.title" onClose={onClose}>
      <p style={{ color: "var(--color-body)", marginTop: 0 }}>{t("cr.reverse.body")}</p>
      {error && (
        <p role="alert" style={{ color: "var(--color-error)" }}>
          {t(error)}
        </p>
      )}
      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose} autoFocus disabled={busy}>
          {t("cr.reverse.keep")}
        </button>
        <button type="button" className="btn-primary" onClick={confirm} disabled={busy}>
          {busy ? t("cr.reverse.confirming") : t("cr.reverse.confirm")}
        </button>
      </DialogFooter>
    </Dialog>
  );
}

// ---- Fee-applied notice (AC-2 / AC-3 recorded fee — "charged at settlement") -

function FeeNotice({ fee, onDismiss }: { fee: number | null; onDismiss: () => void }) {
  const t = useT();
  const feeText = formatFee(fee);
  const body = feeText ? t("cr.fee.body").replace("{fee}", feeText) : t("cr.fee.bodyGeneric");
  return (
    <div
      role="status"
      aria-live="polite"
      className="card"
      style={{ marginTop: "var(--space-16)", borderColor: "var(--color-accent)" }}
      data-testid="cr-fee-notice"
    >
      <h2 style={{ margin: "0 0 var(--space-8)", color: "var(--color-ink)" }}>{t("cr.fee.title")}</h2>
      <p style={{ color: "var(--color-body)", marginTop: 0 }}>{body}</p>
      <button type="button" className="btn-secondary" onClick={onDismiss}>
        {t("cr.fee.dismiss")}
      </button>
    </div>
  );
}

// ---- shared layout primitives ----------------------------------------------

type DepsArg = Parameters<typeof submitCancelBooking>[1];

const srOnly: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
};

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ margin: 0 }}>{title}</h1>
      </header>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "var(--space-16)" }}>
      <dt style={{ color: "var(--color-muted)" }}>{label}</dt>
      <dd style={{ margin: 0, color: "var(--color-ink)", fontWeight: 600 }}>{children}</dd>
    </div>
  );
}

/**
 * A minimal focus-trapped, Esc-closable modal dialog (a11y — UX Interaction Details).
 * Focus is moved into the dialog on open and Esc/backdrop return control to the trigger.
 */
function Dialog({
  titleKey,
  onClose,
  children,
}: {
  titleKey: MessageKey;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = `dlg-${titleKey.replace(/\./g, "-")}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") trapTab(e, ref.current);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "var(--space-16)",
        backgroundColor: "var(--color-overlay)",
        zIndex: 50,
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="card"
        style={{ maxWidth: 480, width: "100%", backgroundColor: "var(--color-surface)" }}
      >
        <h2 id={titleId} style={{ margin: "0 0 var(--space-12)", color: "var(--color-ink)" }}>
          {t(titleKey)}
        </h2>
        {children}
      </div>
    </div>
  );
}

function DialogFooter({ children }: { children: React.ReactNode }) {
  return (
    <footer style={{ display: "flex", gap: "var(--space-12)", marginTop: "var(--space-24)" }}>
      {children}
    </footer>
  );
}

/** Keep Tab focus within the dialog (rudimentary focus trap). */
function trapTab(e: KeyboardEvent, container: HTMLElement | null): void {
  if (!container) return;
  const focusable = container.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
  );
  if (focusable.length === 0) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}
