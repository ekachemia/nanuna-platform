import Link from "next/link";
import { StaffAcceptForm } from "./accept-form";

/**
 * Set-password landing for a provisioned staff invitee — /staff/accept/:token
 * (us_staff_accounts, AC-2 / EDGE-3). Public shell (no session yet — the invitee
 * has not logged in). The single-use Supabase invite token_hash travels in the
 * path; <StaffAcceptForm> (client) forwards it to
 * POST /v1/identity/staff/set-password, which exchanges it server-side. An
 * expired/used invite yields the Invite-expired state and sets no password.
 */
export default function StaffAcceptPage({ params }: { params: { token: string } }) {
  const tokenHash = decodeURIComponent(params.token ?? "");
  return (
    <main
      style={{
        maxWidth: 420,
        margin: "0 auto",
        padding: "var(--space-64) var(--space-24)",
      }}
    >
      <p style={{ marginBottom: "var(--space-16)" }}>
        <Link href="/">← Nanuna</Link>
      </p>
      <StaffAcceptForm tokenHash={tokenHash} />
    </main>
  );
}
