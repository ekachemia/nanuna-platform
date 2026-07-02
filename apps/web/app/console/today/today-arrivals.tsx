"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AuthzRedirect, type AuthzFetchDeps } from "../../../lib/auth/authz-fetch";
import { t } from "../../../lib/i18n";
import {
  apiBase,
  openVisit,
  validateMotherId,
  type MotherSelectError,
} from "../../../lib/billing/visits";
import { handoffKey, type VisitHandoff } from "../visits/[visitId]/visit-tab";

/**
 * Today / Arrivals — the open-visit action (us_open_visit; app_map Today / Arrivals, J3 step OPEN).
 *
 * reception_admin/admin only. The operator confirms the arriving mother's ID (Q-2 — the backend has
 * no mother search in this story's contract; we do NOT invent one, mirroring the reception desk),
 * then presses "Open visit". A NEW open lands on the empty Visit Tab (AC-1); a re-open of a mother
 * who already has an open visit lands on the SAME tab with a neutral already-open notice (AC-2/D-3),
 * never an error. An unknown / non-mother id surfaces an inline "Unknown mother" error with no visit
 * created (EDGE-3/AC-4). All calls route through authzFetch, so a non-operator (403) is redirected to
 * /403 and no visit data is ever painted (AC-4 UI gate; the backend RolesGuard + RLS are the real
 * enforcement).
 *
 * Single-submit guard (EDGE-1 / ux UX-D3): the button disables + shows a spinner on click so a
 * double-click cannot fire two opens — defense-in-depth over the DB partial-unique index, which
 * remains the authoritative single-open guarantee. All copy via i18n (ka+en); tokens only.
 */

export function TodayArrivals() {
  const router = useRouter();
  const [motherId, setMotherId] = useState("");
  const [motherError, setMotherError] = useState<MotherSelectError>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<null | "unknown_mother" | "error">(null);
  const motherFieldId = useId();

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/console/today",
  };

  async function onOpen(e: React.FormEvent) {
    e.preventDefault();
    setOpenError(null);
    const err = validateMotherId(motherId);
    setMotherError(err);
    if (err) return;
    if (opening) return; // single-submit guard (EDGE-1)

    setOpening(true);
    try {
      const out = await openVisit(
        { motherId: motherId.trim() },
        { apiBase: apiBase(), fetch, authz },
      );
      if (out.status === "opened" || out.status === "reused") {
        // Hand the just-opened visit to the tab (no GET-by-id in this story's contract, D-3).
        const handoff: VisitHandoff = { visit: out.visit, reused: out.status === "reused" };
        try {
          sessionStorage.setItem(handoffKey(out.visit.id), JSON.stringify(handoff));
        } catch {
          // If sessionStorage is unavailable the tab shows its cold-landing prompt — not an error.
        }
        router.push(`/console/visits/${encodeURIComponent(out.visit.id)}`);
        return; // navigating away; keep the spinner
      }
      if (out.status === "unknown_mother") setOpenError("unknown_mother");
      else setOpenError("error");
    } catch (e2) {
      if (e2 instanceof AuthzRedirect) return; // redirected; stop
      setOpenError("error");
    }
    setOpening(false);
  }

  return (
    <section aria-label={t("en", "today.title")}>
      <header style={{ marginBottom: "var(--space-24)" }}>
        <h1 style={{ fontSize: "var(--space-32)", margin: 0 }}>{t("en", "today.title")}</h1>
        <p style={{ color: "var(--color-muted)", margin: "var(--space-4) 0 0" }}>
          {t("en", "today.subtitle")}
        </p>
      </header>

      {/* Empty arrivals: the find-mother action stays available (a visit needs no booking, §6). */}
      <p role="status" style={{ color: "var(--color-muted)", marginBottom: "var(--space-16)" }}>
        {t("en", "today.empty")}
      </p>

      <form className="card" onSubmit={onOpen} noValidate>
        <h2 style={{ marginTop: 0 }}>{t("en", "today.mother.heading")}</h2>
        <p style={{ color: "var(--color-muted)" }}>{t("en", "today.mother.help")}</p>

        {openError && (
          <p
            role="alert"
            tabIndex={-1}
            className="field-error"
            style={{ marginBottom: "var(--space-16)" }}
          >
            {t(
              "en",
              openError === "unknown_mother"
                ? "today.open.error.unknownMother"
                : "today.open.error.server",
            )}
          </p>
        )}

        <div className="field">
          <label htmlFor={motherFieldId}>{t("en", "today.mother.label")}</label>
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

        <button
          type="submit"
          className="btn-primary"
          disabled={opening}
          aria-busy={opening}
        >
          {opening ? t("en", "today.open.opening") : t("en", "today.open.action")}
        </button>
      </form>
    </section>
  );
}
