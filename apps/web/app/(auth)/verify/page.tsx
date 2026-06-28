import Link from "next/link";
import { Suspense } from "react";
import { VerifyResult } from "./verify-result";

/**
 * Email-verification landing — /verify (us_mother_signup, AC-2 / EDGE-2/3/4).
 * The emailed Supabase link carries `token_hash`; <VerifyResult/> (client) runs
 * auth.verifyOtp and renders the success / already-verified / expired / invalid
 * state. useSearchParams requires a Suspense boundary in the App Router.
 */
export default function VerifyPage() {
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
        <VerifyResult />
      </Suspense>
    </main>
  );
}
