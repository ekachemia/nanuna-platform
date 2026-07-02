import Link from "next/link";
import { t } from "../../../../../lib/i18n";
import { getLocale } from "../../../../../lib/i18n/server";
import { CreateServiceForm } from "./create-service-form";

/**
 * Create-service route — /console/catalog/services/new (us_service_catalog AC-1).
 * reception_admin/admin only: <CreateServiceForm> posts through authzFetch, so a
 * non-operator is redirected to /403 (backend RolesGuard is authoritative).
 * app_map: /console/catalog/services/new (role: reception_admin/admin).
 */
export default function CreateServicePage() {
  return (
    <main
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <p style={{ marginBottom: "var(--space-16)" }}>
        <Link href="/console/catalog/services">← {t(getLocale(), "catalog.form.back")}</Link>
      </p>
      <CreateServiceForm />
    </main>
  );
}
