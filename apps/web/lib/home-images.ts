/**
 * Home-page photography — the ONE place the landing's images are configured.
 *
 * To change a home-page photo, either:
 *   1. Replace the file in place — apps/web/public/hero.jpg, childcare.png or
 *      about.png (same filename, no code change), OR
 *   2. Point these constants at a different public path below.
 *
 * The landing references only these constants (never a hardcoded "/hero.jpg"),
 * so a swap here (or a file replace) updates every usage.
 */

/*
 * Each constant names the SLOT it fills, not the photograph in it — so swapping
 * two photos is a swap of the paths below, nothing else.
 * The hero keeps the rooftop brunch shot, as requested.
 */

/** Hero portrait (top of the page). Public path under apps/web/public/. */
export const HERO_IMAGE = "/spa-brunch.jpg";

/** Childcare band photo (2nd image). Public path under apps/web/public/. */
export const CHILDCARE_IMAGE = "/childcare.jpg";

/** About / salon section photo (3rd image). Public path under apps/web/public/. */
export const ABOUT_IMAGE = "/about.jpg";

/**
 * Terrace café photo — sits beside the café menu. Client-supplied, and the only
 * photograph on the page actually shot at a café table; the band previously
 * borrowed the salon interior, which read as a mistake next to a menu.
 */
export const BAR_IMAGE = "/cafe-terrace.jpg";

/**
 * Shop / accessories photo. No product photography exists yet, so the shop band
 * and its three product cards render tinted blobs instead of an <img>. Set this
 * to a public path to switch the band over to a real photo.
 */
export const SHOP_IMAGE: string | null = null;

/** Auth split-screen brand panel photo (Specs v2: "warm, one mother"). */
export const AUTH_IMAGE = "/hero.jpg";
