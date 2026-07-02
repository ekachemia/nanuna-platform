import { CheckinConsole } from "./checkin-console";

/**
 * Child check-in route — /console/childcare/checkin (us_child_checkin_assign; ux.md
 * Reception console Childcare area, role: reception_admin / nanuna). The head of the
 * J3 reception visit lifecycle spine: the operator checks a mother's present
 * child(ren) in and the system auto-assigns an under-capacity Nanuna (AC-2, D-1).
 *
 * <CheckinConsole> drives POST /v1/childcare/checkin through authzFetch, so a
 * non-operator (mother) is redirected to /403 before any result is painted (threat
 * model UI gate; the backend RolesGuard + RLS are the authoritative enforcement).
 */
export default function ChildCheckinPage() {
  return (
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <CheckinConsole />
    </main>
  );
}
