import { TodayArrivals } from "./today-arrivals";

/**
 * Today / Arrivals route — /console/today (us_open_visit; app_map Today / Arrivals, role:
 * reception_admin/admin). The launch point for J3 (the reception visit lifecycle): the operator
 * finds the arriving mother and opens her visit. Open routes through authzFetch so a non-operator is
 * redirected to /403 before any visit data renders; the backend RolesGuard + RLS are the real
 * enforcement (tech.md threat model).
 */
export default function TodayPage() {
  return (
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <TodayArrivals />
    </main>
  );
}
