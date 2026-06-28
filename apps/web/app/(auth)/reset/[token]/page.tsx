import Link from "next/link";
import { ResetForm } from "./reset-form";

/**
 * Set-new-password landing — /reset/:token (us_mother_login, AC-6 / EDGE-2).
 * Public/Auth shell. The single-use Supabase recovery token_hash travels in the
 * path; <ResetForm> (client) forwards it to POST /v1/identity/reset-password,
 * which exchanges it server-side. An expired/used/invalid token yields the
 * Reset-failed state and changes no password.
 */
export default function ResetPage({ params }: { params: { token: string } }) {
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
      <ResetForm tokenHash={tokenHash} />
    </main>
  );
}
