import { CaregiverDashboard } from "./caregiver-dashboard";

/**
 * Caregiver dashboard route — /caregiver (us_nanuna_dashboard; app_map J5, role:
 * nanuna). The default landing for a logged-in caregiver: her currently-assigned
 * in_care children, scoped server-side by auth.uid() (§3, AC-1). This is the
 * SEPARATE caregiver app area with no reception/billing navigation (ux DL-1; AC-5).
 *
 * <CaregiverDashboard> loads GET /v1/childcare/dashboard through authzFetch, so a
 * non-caregiver (403) is redirected to /403 before any data is painted (threat model
 * UI gate; the backend RolesGuard + RLS are the authoritative enforcement).
 */
export default function CaregiverDashboardPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <CaregiverDashboard />
    </main>
  );
}
