"use client";

import { useSearchParams } from "next/navigation";
import { DEFAULT_LOCALE, t } from "../../../lib/i18n";

/**
 * Session-expired banner (us_role_access_control, ux.md "Session-expired /
 * re-login"). Renders only when /login is reached with ?expired=1 (EDGE-4 /
 * EDGE-5). role="status" (informational, NOT assertive — the user acts via the
 * form). Copy comes from i18n. No distinction is made between "never logged in"
 * and "expired" — both surface the same neutral banner (no session-state leak).
 */
export function ExpiredSessionBanner() {
  const params = useSearchParams();
  if (params.get("expired") !== "1") return null;

  // SSR/primary locale is Georgian; both strings shown bilingually like the rest
  // of the auth shell until a locale toggle lands.
  return (
    <div
      role="status"
      style={{
        marginBottom: "var(--space-16)",
        padding: "var(--space-12) var(--space-16)",
        borderRadius: "var(--radius-md)",
        backgroundColor: "var(--color-primary-tint)",
        color: "var(--color-primary-hover)",
        border: "1px solid var(--color-border)",
      }}
    >
      <p style={{ margin: 0, color: "var(--color-primary-hover)" }}>
        {t("en", "sessionExpired.banner")}
      </p>
      <p
        lang="ka"
        style={{ margin: 0, color: "var(--color-primary-hover)" }}
      >
        {t(DEFAULT_LOCALE, "sessionExpired.banner")}
      </p>
    </div>
  );
}
