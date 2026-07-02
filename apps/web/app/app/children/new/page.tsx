import Link from "next/link";
import { t } from "../../../../lib/i18n";
import { getLocale } from "../../../../lib/i18n/server";
import { AddChildForm } from "./add-child-form";

/**
 * Add child route — /app/children/new (us_create_child_profile; app_map Mother app,
 * guard: auth, verified, role:mother). The form posts through authzFetch, so a
 * denial redirects (AC-3); the backend RolesGuard + RLS are authoritative. The
 * sensitive care fields + photo are optional (AC-1); the photo is uploaded to the
 * private child-photos bucket and only its PATH is sent (D-1).
 */
export default function NewChildPage() {
  return (
    <main
      style={{
        maxWidth: 560,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <p style={{ marginBottom: "var(--space-16)" }}>
        <Link href="/app/children">← {t(getLocale(), "children.add.back")}</Link>
      </p>
      <AddChildForm />
    </main>
  );
}
