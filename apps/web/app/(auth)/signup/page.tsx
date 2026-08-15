import { AuthShell } from "../auth-shell";
import { SignupForm } from "./signup-form";

/**
 * Sign up — Public/Auth shell. Route /signup per ux/app_map.md.
 *
 * Specs v2 describes sign-up as the same panel as log in with one extra field,
 * reached by a link rather than as a separate page. Both routes therefore render
 * the identical <AuthShell> frame, and each form carries the switch link to the
 * other — visually the panel flips in place while /login and /signup both keep
 * working (existing links, e2e specs and the landing CTA all target /signup).
 *
 * us_mother_signup is untouched: the form, inline validation, the explicit
 * already-registered notice (D-2), and the check-your-email + resend states all
 * live in <SignupForm/>.
 */
export default function SignupPage() {
  return (
    <AuthShell>
      <SignupForm />
    </AuthShell>
  );
}
