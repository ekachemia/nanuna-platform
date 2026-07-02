import { ResourceConsole } from "./resource-console";

/**
 * Providers & rooms route — /console/catalog/resources (us_providers_rooms).
 * reception_admin/admin only: <ResourceConsole> loads the lists through authzFetch, so
 * a non-operator is redirected to /403 before any resource data renders. The backend
 * RolesGuard + RLS are the authoritative enforcement; this is the UI gate. app_map:
 * /console/catalog/resources (role: reception_admin/admin).
 */
export default function CatalogResourcesPage() {
  return (
    <main
      style={{
        maxWidth: 960,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <ResourceConsole />
    </main>
  );
}
