import Link from "next/link";
import { Suspense } from "react";
import { ExpiredSessionBanner } from "./expired-banner";
import { ReturnToField } from "./return-to-field";

/**
 * Log in — Public/Auth shell. Route /login per ux/app_map.md.
 * TODO bind to POST /v1/identity/login per stories/us_mother_login.
 * Handles (future): invalid-credentials, account-locked (~15m), verify-email-first.
 *
 * us_role_access_control adds the Session-expired affordance: when reached as
 * /login?expired=1 (EDGE-4 — unauthenticated / expired session, or EDGE-5 stale
 * role forcing re-auth), an inline role="status" banner explains the session
 * ended. A sanitized `returnTo` is preserved so re-login returns the user to the
 * route they were on — subject to a fresh authz check (re-login never bypasses
 * AC-1..6). This story does NOT re-implement login; it only adds the banner +
 * return-to wiring.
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

      {/* Banner reads ?expired=1 — client-only, wrapped in Suspense per Next.js
          App Router rules for useSearchParams. */}
      <Suspense fallback={null}>
        <ExpiredSessionBanner />
      </Suspense>

      <div className="card">
        <h1 style={{ fontSize: 26 }}>Log in</h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          შესვლა
        </p>

        {/* TODO bind to POST /v1/identity/login (us_mother_login). No backend wiring yet. */}
        <form>
          {/* Preserve the sanitized return destination for post-login routing. */}
          <Suspense fallback={null}>
            <ReturnToField />
          </Suspense>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <button type="submit" className="btn-primary" style={{ width: "100%" }}>
            Log in
          </button>
        </form>

        <p style={{ marginTop: "var(--space-24)", marginBottom: 0 }}>
          <Link href="/forgot">Forgot password?</Link>
        </p>
        <p style={{ marginBottom: 0 }}>
          New to Nanuna? <Link href="/signup">Sign up</Link>
        </p>
      </div>
    </main>
  );
}
