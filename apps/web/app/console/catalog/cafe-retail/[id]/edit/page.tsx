import Link from "next/link";
import { t } from "../../../../../../lib/i18n";
import { getLocale } from "../../../../../../lib/i18n/server";
import { EditCafeItemForm } from "./edit-cafe-item-form";

/**
 * Edit-item route — /console/catalog/cafe-retail/:id/edit (us_cafe_retail_catalog AC-2).
 * reception_admin/admin only: <EditCafeItemForm> reads + PATCHes through authzFetch, so
 * a non-operator is redirected to /403 (backend RolesGuard is authoritative).
 * app_map: /console/catalog/cafe-retail/:id/edit (role: reception_admin/admin).
 */
export default function EditCafeItemPage({ params }: { params: { id: string } }) {
  return (
    <main
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <p style={{ marginBottom: "var(--space-16)" }}>
        <Link href="/console/catalog/cafe-retail">← {t(getLocale(), "cafeCatalog.form.back")}</Link>
      </p>
      <EditCafeItemForm itemId={params.id} />
    </main>
  );
}
