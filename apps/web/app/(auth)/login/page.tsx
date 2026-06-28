import Link from "next/link";
import { Suspense } from "react";
import { ExpiredSessionBanner } from "./expired-banner";
import { LoginForm } from "./login-form";

/**
 * Log in — Public/Auth shell. Route /login per ux/app_map.md.
 *
 * us_mother_login binds the form to POST /v1/identity/login and renders the
 * discriminated outcomes inline (invalid-credentials AC-3, account-locked ~15m
 * AC-4/EDGE-3, verify-email-first + resend AC-2, authenticated AC-1). The
 * heading + form now live in <LoginForm> (client) so it can drive the request
 * and read the sanitized returnTo for post-login routing.
 *
 * us_role_access_control's Session-expired affordance is preserved: reached as
 * /login?expired=1, an inline role="status" banner explains the session ended;
 * <LoginForm> re-reads the sanitized `returnTo` so re-login returns the user to
 * the route they were on — subject to a fresh authz check (never bypasses AC-1..6).
 * useSearchParams requires a Suspense boundary in the App Router.
 */
export default function LoginPage() {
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

      <Suspense fallback={null}>
        <ExpiredSessionBanner />
      </Suspense>

      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
