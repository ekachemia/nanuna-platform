import { ReleaseConsole } from "./release-console";

/**
 * Child release route — /console/childcare/release (us_child_release; ux.md
 * Reception console Childcare area, role: reception_admin / nanuna). The release
 * step of the J3 reception visit lifecycle spine: the operator captures the
 * registered mother's PIN/QR confirm and the system closes the child's chain of
 * custody, stamps check_out_at, and triggers childcare metering (AC-1/AC-4).
 *
 * <ReleaseConsole> drives POST /v1/childcare/release through authzFetch, so a
 * non-operator (mother) is redirected to /403 before any result is painted (threat
 * model UI gate; the backend RolesGuard + RLS are the authoritative enforcement).
 * The authorization that actually RELEASES is the mother confirm token, not the
 * operator role (§M+3.5).
 */
export default function ChildReleasePage() {
  return (
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <ReleaseConsole />
    </main>
  );
}
