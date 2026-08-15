import { Suspense } from "react";
import { AuthShell } from "../auth-shell";
import { VerifyResult } from "./verify-result";

/**
 * Email-verification landing — /verify (us_mother_signup, AC-2 / EDGE-2/3/4).
 * The emailed Supabase link carries `token_hash`; <VerifyResult/> (client) runs
 * auth.verifyOtp and renders the success / already-verified / expired / invalid
 * state. useSearchParams requires a Suspense boundary in the App Router.
 */
export default function VerifyPage() {
  return (
    <AuthShell>
      <Suspense fallback={null}>
        <VerifyResult />
      </Suspense>
    </AuthShell>
  );
}
