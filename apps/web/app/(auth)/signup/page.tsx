import Link from "next/link";
import { SignupForm } from "./signup-form";

/**
 * Sign up — Public/Auth shell. Route /signup per ux/app_map.md.
 * us_mother_signup: the form, inline validation, the explicit
 * already-registered notice (D-2), and the check-your-email + resend states all
 * live in <SignupForm/> (client). This shell is the static frame.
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
      <SignupForm />
    </main>
  );
}
