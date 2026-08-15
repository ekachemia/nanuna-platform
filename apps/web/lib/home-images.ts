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

/** Hero portrait (top of the page). Public path under apps/web/public/. */
export const HERO_IMAGE = "/hero.jpg";

/** Childcare band photo (2nd image). Public path under apps/web/public/. */
export const CHILDCARE_IMAGE = "/childcare.jpg";

/** About / salon section photo (3rd image). Public path under apps/web/public/. */
export const ABOUT_IMAGE = "/about.jpg";

/** Rooftop café photo. Public path under apps/web/public/. */
export const BAR_IMAGE = "/spa-brunch.jpg";

/**
 * Shop / accessories photo. No product photography exists yet, so the shop band
 * and its three product cards render tinted blobs instead of an <img>. Set this
 * to a public path to switch the band over to a real photo.
 */
export const SHOP_IMAGE: string | null = null;
