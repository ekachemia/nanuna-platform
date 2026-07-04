"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { type MessageKey } from "../../../lib/i18n";
import { useT } from "../../../lib/i18n/locale-context";
import { apiBase, listOwnBookings, type Booking } from "../../../lib/scheduling/bookings";

/**
 * My bookings — a MOTHER reads HER OWN bookings (us_book_appointment AC-6; /app/bookings,
 * Journey J4 entry). Binds GET /v1/scheduling/bookings; her tenant scope is her session
 * (RLS mother_id = auth.uid()), never a client id. Reads through authzFetch so a denial
 * redirects and no booking data is painted.
 *
 * Required UI states, all reachable: loading, empty (with a "Book a service" CTA),
 * error (with retry), and the populated list. Copy via useT() (ka+en); Coral Crush
 * tokens only; a11y: a real list with a labelled region and a status pill per row
 * (status conveyed by text, not colour alone).
 */

const STATUS_LABEL: Record<Booking["status"], MessageKey> = {
  booked: "bookings.status.booked",
  in_progress: "bookings.status.in_progress",
  done: "bookings.status.done",
  cancelled: "bookings.status.cancelled",
  no_show: "bookings.status.no_show",
};

type LoadState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; bookings: Booking[] };

export function MyBookings() {
  const t = useT();
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  const authz: AuthzFetchDeps = useMemo(
    () => ({
      fetch,
      redirect: (target) => window.location.assign(target),
      currentPath: "/app/bookings",
    }),
    [],
  );

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const out = await listOwnBookings({ apiBase: apiBase(), fetch, authz });
      if (out.status === "ok") setState({ phase: "ready", bookings: out.bookings });
      else setState({ phase: "error" });
    } catch (e) {
      if (e instanceof AuthzRedirect) return;
      setState({ phase: "error" });
    }
  }, [authz]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label={t("bookings.title")}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "var(--space-16)",
          marginBottom: "var(--space-24)",
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>{t("bookings.title")}</h1>
          <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
            {t("bookings.subtitle")}
          </p>
        </div>
        <Link href="/app/book" className="btn-primary">
          {t("bookings.book")}
        </Link>
      </header>

      {state.phase === "loading" && (
        <p role="status" style={{ color: "var(--color-muted)" }}>
          {t("bookings.loading")}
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
            {t("bookings.error")}
          </p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            {t("bookings.retry")}
          </button>
        </div>
      )}

      {state.phase === "ready" && state.bookings.length === 0 && (
        <div role="status" className="card" style={{ textAlign: "center", color: "var(--color-body)" }}>
          <p style={{ marginBottom: "var(--space-16)" }}>{t("bookings.empty")}</p>
          <Link href="/app/book" className="btn-primary">
            {t("bookings.book")}
          </Link>
        </div>
      )}

      {state.phase === "ready" && state.bookings.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "var(--space-12)" }}>
          {state.bookings.map((b) => (
            <li key={b.id} className="card">
              {/* Row links into the J4 Booking detail hub (us_cancel_reschedule). */}
              <Link
                href={`/app/bookings/${b.id}`}
                aria-label={`${t("bookings.open")} — ${b.startAt}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "var(--space-16)",
                  textDecoration: "none",
                  color: "inherit",
                }}
              >
                <span style={{ color: "var(--color-ink)" }}>
                  <time dateTime={b.startAt}>{b.startAt}</time>
                  {" – "}
                  <time dateTime={b.endAt}>{b.endAt}</time>
                </span>
                <span className="pill">{t(STATUS_LABEL[b.status])}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
