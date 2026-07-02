import Link from "next/link";
import { t } from "../../../../../../../lib/i18n";
import { getLocale } from "../../../../../../../lib/i18n/server";
import { EditRoomForm } from "./edit-room-form";

/**
 * Edit-room route — /console/catalog/resources/rooms/:id/edit (us_providers_rooms AC-3).
 * reception_admin/admin only: <EditRoomForm> reads + PATCHes through authzFetch, so a
 * non-operator is redirected to /403 (backend RolesGuard is authoritative).
 */
export default function EditRoomPage({ params }: { params: { id: string } }) {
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
      <EditRoomForm roomId={params.id} />
    </main>
  );
}
