import { AuthShell } from "../../auth-shell";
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
    <AuthShell>
      <ResetForm tokenHash={tokenHash} />
    </AuthShell>
  );
}
