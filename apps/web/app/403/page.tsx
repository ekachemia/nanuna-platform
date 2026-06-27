import Link from "next/link";
import { DEFAULT_LOCALE, t } from "../../lib/i18n";

/**
 * Forbidden / not-authorized — route /403 (us_role_access_control, ux.md).
 * Reached when an authenticated request fails a role or tenant-scope check
 * (AC-6) — including a mother requesting another tenant's resource (EDGE-1 IDOR).
 *
 * It is the TERMINAL denial state and must look identical whether the resource
 * doesn't exist or exists-but-forbidden (EDGE-1 anti-enumeration): neutral copy,
 * never any fragment of the protected data, no owner/id/resource hint. The denial
 * is audited server-side (AC-6) with no UI affordance exposing it.
 *
 * a11y (ux.md): focus moves to the heading on entry; the notice is a labelled
 * region; "Back to home" is a real link in tab order. All strings via i18n.
 */
export default function ForbiddenPage() {
  // SSR default to Georgian (primary). A client locale toggle lands with the
  // localization work; both languages already exist in the catalog.
  const locale = DEFAULT_LOCALE;

  return (
    <main
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "var(--space-64) var(--space-24)",
        minHeight: "60vh",
        display: "flex",
        alignItems: "center",
      }}
    >
      <section
        role="region"
        aria-label={t(locale, "forbidden.region")}
        className="card"
        style={{ textAlign: "center", width: "100%" }}
      >
        {/* Informational icon — access boundary, not an alarming error.
            aria-hidden: meaning is carried by the heading + body text, never by
            color/icon alone (WCAG AA). */}
        <div
          aria-hidden="true"
          style={{
            width: 56,
            height: 56,
            margin: "0 auto var(--space-16)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "var(--radius-pill)",
            backgroundColor: "var(--color-primary-tint)",
            color: "var(--color-primary)",
          }}
        >
          {/* Lock glyph — inline SVG sized by dimensions, colored via the teal
              token (currentColor). No font-size literal. */}
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>

        <h1
          // Focus target on entry (ux.md keyboard nav). autoFocus on a
          // tabindex=-1 heading moves SR + keyboard focus here without a client
          // effect; aria-live announces the notice.
          tabIndex={-1}
          autoFocus
          aria-live="polite"
        >
          {t("en", "forbidden.title")}
        </h1>
        <p lang="ka" style={{ color: "var(--color-muted)", marginBottom: "var(--space-16)" }}>
          {t("ka", "forbidden.title")}
        </p>

        <p>{t("en", "forbidden.body")}</p>
        <p lang="ka" style={{ color: "var(--color-body)" }}>
          {t("ka", "forbidden.body")}
        </p>

        <div
          style={{
            display: "flex",
            gap: "var(--space-12)",
            justifyContent: "center",
            flexWrap: "wrap",
            marginTop: "var(--space-24)",
          }}
        >
          {/* Primary CTA back to home. The per-role home (/app, /console/today,
              /caregiver) is resolved by the authed shell; "/" is the safe,
              role-agnostic default reachable without leaking role state. */}
          <Link href="/" className="btn-primary">
            {t("en", "forbidden.primary")} · {t("ka", "forbidden.primary")}
          </Link>
        </div>
      </section>
    </main>
  );
}
