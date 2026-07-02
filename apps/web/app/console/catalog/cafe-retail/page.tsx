import { CafeCatalog } from "./cafe-catalog";

/**
 * Café/retail catalog route — /console/catalog/cafe-retail (us_cafe_retail_catalog).
 * reception_admin/admin only: <CafeCatalog> loads the list through authzFetch, so a
 * non-operator is redirected to /403 before any catalog data renders. The backend
 * RolesGuard + RLS are the authoritative enforcement (tech.md AC-4); this is the UI
 * gate. app_map: /console/catalog/cafe-retail (role: reception_admin/admin).
 */
export default function CafeRetailCatalogPage() {
  return (
    <main
      style={{
        maxWidth: 960,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <CafeCatalog />
    </main>
  );
}
