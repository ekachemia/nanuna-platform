import Link from "next/link";
import { ForgotForm } from "./forgot-form";

/**
 * Forgot-password request — /forgot (us_mother_login, AC-5 / EDGE-1). Public/Auth
 * shell. The form (client) binds to POST /v1/identity/forgot-password and always
 * advances to the neutral reset-link-sent confirmation (anti-enumeration).
 */
export default function ForgotPage() {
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
      <ForgotForm />
    </main>
  );
}
