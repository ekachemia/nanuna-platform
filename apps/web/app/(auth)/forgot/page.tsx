import { AuthShell } from "../auth-shell";
import { ForgotForm } from "./forgot-form";

/**
 * Forgot-password request — /forgot (us_mother_login, AC-5 / EDGE-1). Public/Auth
 * shell. The form (client) binds to POST /v1/identity/forgot-password and always
 * advances to the neutral reset-link-sent confirmation (anti-enumeration).
 */
export default function ForgotPage() {
  return (
    <AuthShell>
      <ForgotForm />
    </AuthShell>
  );
}
