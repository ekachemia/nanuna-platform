import { Suspense } from "react";
import { AuthShell } from "../auth-shell";
import { ExpiredSessionBanner } from "./expired-banner";
import { LoginForm } from "./login-form";

/**
 * Log in — Public/Auth shell. Route /login per ux/app_map.md.
 *
 * The frame is <AuthShell> (Specs v2, AUTH · SLOTS): ticker, logo-only header,
 * form panel left, peach brand panel right. Everything below is unchanged —
 * us_mother_login still binds the form to POST /v1/identity/login and renders
 * the discriminated outcomes inline (invalid-credentials AC-3, account-locked
 * ~15m AC-4/EDGE-3, verify-email-first + resend AC-2, authenticated AC-1).
 *
 * us_role_access_control's Session-expired affordance is preserved: reached as
 * /login?expired=1, an inline role="status" banner explains the session ended;
 * <LoginForm> re-reads the sanitized `returnTo` so re-login returns the user to
 * the route they were on — subject to a fresh authz check (never bypasses AC-1..6).
 * useSearchParams requires a Suspense boundary in the App Router.
 */
export default function LoginPage() {
  return (
    <AuthShell>
      <Suspense fallback={null}>
        <ExpiredSessionBanner />
      </Suspense>

      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
