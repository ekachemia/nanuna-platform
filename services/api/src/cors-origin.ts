/**
 * Which browser origins may call this API.
 *
 * CORS decides whether a browser lets JavaScript on some website READ this
 * API's responses. It is not an authentication boundary — curl, scripts and
 * servers ignore it entirely. The real protections are JwtAuthGuard (is the
 * token real?), RolesGuard (is this role allowed?) and the per-request tenant
 * scoping in each service. CORS just keeps other people's WEBSITES from using a
 * signed-in visitor's browser as a proxy.
 *
 * The previous rule allowed any origin ending in `.vercel.app`, which is every
 * Vercel deployment on the internet rather than only ours.
 */

/** Origins allowed by default when CORS_ORIGINS is not set. */
export const DEFAULT_ALLOWED_ORIGINS = [
  'https://nanuna.ge',
  'https://www.nanuna.ge',
  'http://localhost:3000',
];

/**
 * The suffix Vercel issues to THIS account's deployments.
 *
 * The team slug is the part that cannot be spoofed: anyone can create a project
 * called `nanuna-platform-web-something` and get `nanuna-platform-web-something
 * .vercel.app`, so matching on the project prefix alone would still let a
 * stranger's deployment in. The `-<team>-projects.vercel.app` tail is issued per
 * Vercel account, so it is the part worth anchoring on.
 *
 * Override with VERCEL_PREVIEW_SUFFIX if the Vercel team is ever renamed — no
 * code change or redeploy of this file required.
 */
export const DEFAULT_PREVIEW_SUFFIX = '-ekaterine-chemias-projects.vercel.app';

/** Parse the comma-separated CORS_ORIGINS env var into a clean list. */
export function parseAllowedOrigins(raw: string | undefined): string[] {
  return (raw ?? DEFAULT_ALLOWED_ORIGINS.join(','))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * True when `origin` may call this API from a browser.
 *
 * A missing Origin header means the request did not come from a browser page
 * (curl, a health check, server-to-server) — CORS does not apply to those, so
 * they are allowed through and stopped by the auth guards instead.
 */
export function isAllowedOrigin(
  origin: string | undefined,
  allowed: string[],
  previewSuffix: string = DEFAULT_PREVIEW_SUFFIX,
): boolean {
  if (!origin) return true;
  if (allowed.includes(origin)) return true;
  return (
    origin.startsWith('https://nanuna-platform-web') &&
    origin.endsWith(previewSuffix) &&
    // Reject anything smuggling a second host in, e.g. https://a.com#x<suffix>
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)
  );
}
