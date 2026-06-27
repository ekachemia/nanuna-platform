import Link from "next/link";

/**
 * Sign up — Public/Auth shell. Route /signup per ux/app_map.md.
 * TODO bind to POST /v1/identity/signup per stories/us_mother_signup.
 * On success (future): check-your-email screen → verification email (us_email_verification).
 */
export default function SignupPage() {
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
      <div className="card">
        <h1 style={{ fontSize: 26 }}>Create your account</h1>
        <p lang="ka" style={{ color: "var(--color-muted)" }}>
          ანგარიშის შექმნა
        </p>

        {/* TODO bind to POST /v1/identity/signup (us_mother_signup). No backend wiring yet. */}
        <form>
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
              autoComplete="new-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="confirm">Confirm password</label>
            <input
              id="confirm"
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
            />
          </div>
          <button type="submit" className="btn-primary" style={{ width: "100%" }}>
            Sign up
          </button>
        </form>

        <p style={{ marginTop: "var(--space-24)", marginBottom: 0 }}>
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </div>
    </main>
  );
}
