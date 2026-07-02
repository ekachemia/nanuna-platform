import Link from "next/link";
import { t } from "../../../../../../../lib/i18n";
import { getLocale } from "../../../../../../../lib/i18n/server";
import { EditProviderForm } from "./edit-provider-form";

/**
 * Edit-provider route — /console/catalog/resources/providers/:id/edit (us_providers_rooms
 * AC-3). reception_admin/admin only: <EditProviderForm> reads + PATCHes through authzFetch,
 * so a non-operator is redirected to /403 (backend RolesGuard is authoritative).
 */
export default function EditProviderPage({ params }: { params: { id: string } }) {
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
      <EditProviderForm providerId={params.id} />
    </main>
  );
}
