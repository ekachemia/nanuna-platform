import { StaffList } from "./staff-list";

/**
 * Staff list route — /console/staff (us_staff_accounts, AC-3 admin view + AC-4
 * role change). Admin-only: <StaffList> loads the list through authzFetch, so a
 * non-admin is redirected to /403 before any staff data renders. The backend
 * AdminGuard + RLS are the authoritative enforcement (spec OOS-3); this is the UI
 * gate. app_map: /console/staff (role:admin).
 */
export default function StaffPage() {
  return (
    <main
      style={{
        maxWidth: 880,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <StaffList />
    </main>
  );
}
