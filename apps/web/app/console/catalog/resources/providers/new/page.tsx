import Link from "next/link";
import { t } from "../../../../../../lib/i18n";
import { getLocale } from "../../../../../../lib/i18n/server";
import { CreateProviderForm } from "./create-provider-form";

/**
 * Create-provider route — /console/catalog/resources/providers/new (us_providers_rooms
 * AC-1). reception_admin/admin only: <CreateProviderForm> posts through authzFetch, so a
 * non-operator is redirected to /403 (backend RolesGuard is authoritative).
 */
export default function CreateProviderPage() {
  return (
    <main
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <p style={{ marginBottom: "var(--space-16)" }}>
        <Link href="/console/catalog/resources">← {t(getLocale(), "resources.form.back")}</Link>
      </p>
      <CreateProviderForm />
    </main>
  );
}
