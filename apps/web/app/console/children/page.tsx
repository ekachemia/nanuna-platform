import { ReceptionDesk } from "./reception-desk";

/**
 * Reception desk — child profile management on a mother's behalf
 * (us_reception_manage_child). Route /console/children (role: reception_admin /
 * admin). <ReceptionDesk> drives the reception endpoints through authzFetch, so a
 * non-operator (mother/nanuna) is redirected to /403 before any mother data
 * renders (AC-4 / EDGE-5 UI gate; the backend RolesGuard is the authoritative
 * enforcement). app_map: /console/children — "Desk: find/select mother →
 * add/edit on behalf".
 */
export default function ReceptionChildrenPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <ReceptionDesk />
    </main>
  );
}
