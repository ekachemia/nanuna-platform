import { WalkInConsole } from "./walk-in-console";

/**
 * Walk-in create route — /console/bookings/new (us_walk_in_booking; app_map J3, role:
 * reception_admin/admin). The reception desk slots an on-arrival walk-in for a chosen
 * mother. <WalkInConsole> loads the active service/provider/room lists through authzFetch,
 * so a non-operator is redirected to /403 before any form renders; the backend RolesGuard
 * + RLS are the authoritative enforcement (tech.md threat model). This is the UI gate.
 */
export default function WalkInNewPage() {
  return (
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <WalkInConsole />
    </main>
  );
}
