import { ServiceCatalog } from "./service-catalog";

/**
 * Service catalog route — /console/catalog/services (us_service_catalog).
 * reception_admin/admin only: <ServiceCatalog> loads the list through authzFetch, so
 * a non-operator is redirected to /403 before any catalog data renders. The backend
 * RolesGuard + RLS are the authoritative enforcement (tech.md D-3); this is the UI
 * gate. app_map: /console/catalog/services (role: reception_admin/admin).
 */
export default function CatalogServicesPage() {
  return (
    <main
      style={{
        maxWidth: 960,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <ServiceCatalog />
    </main>
  );
}
