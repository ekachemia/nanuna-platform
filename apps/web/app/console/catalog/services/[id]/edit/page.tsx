import Link from "next/link";
import { t } from "../../../../../../lib/i18n";
import { getLocale } from "../../../../../../lib/i18n/server";
import { EditServiceForm } from "./edit-service-form";

/**
 * Edit-service route — /console/catalog/services/:id/edit (us_service_catalog AC-2).
 * reception_admin/admin only: <EditServiceForm> reads + PATCHes through authzFetch, so
 * a non-operator is redirected to /403 (backend RolesGuard is authoritative).
 * app_map: /console/catalog/services/:id/edit (role: reception_admin/admin).
 */
export default function EditServicePage({ params }: { params: { id: string } }) {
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
      <EditServiceForm serviceId={params.id} />
    </main>
  );
}
