import { Landing } from "./(landing)/landing";

/**
 * Nanuna home / landing page.
 *
 * A faithful port of the claude.ai design. The landing is a Client Component
 * (interactive mobile nav + in-page scroll nav) rendered here by the route's
 * Server Component. The global AppHeader is intentionally omitted on "/" (see
 * components/site-header.tsx) — the landing carries its own nav.
 */
export default function HomePage() {
  return <Landing />;
}
