import { redirect } from "next/navigation";

/**
 * /app index — a mother's default landing after login/verification.
 *
 * The mother app has no bare-`/app` screen, but the login form redirects here
 * (login-form.tsx: `returnTo ?? "/app"`), so a fresh login previously 404'd.
 * Send the mother to her bookings — the primary mother surface, which itself
 * offers a "Book a service" CTA in its empty state for a first-time mother.
 */
export default function AppIndexPage() {
  redirect("/app/bookings");
}
