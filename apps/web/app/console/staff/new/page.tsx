import Link from "next/link";
import { t } from "../../../../lib/i18n";
import { getLocale } from "../../../../lib/i18n/server";
import { CreateStaffForm } from "./create-staff-form";

/**
 * Create-staff route — /console/staff/new (us_staff_accounts, AC-1 / EDGE-1).
 * Admin-only: <CreateStaffForm> posts through authzFetch, so a non-admin is
 * redirected to /403 (AC-3 UI gate; backend AdminGuard is authoritative). The role
 * selector offers only operator roles (reception_admin / nanuna), EDGE-2.
 * app_map: /console/staff/new (role:admin).
 */
export default function CreateStaffPage() {
  return (
    <main
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <p style={{ marginBottom: "var(--space-16)" }}>
        <Link href="/console/staff">← {t(getLocale(), "staff.create.back")}</Link>
      </p>
      <CreateStaffForm />
    </main>
  );
}
