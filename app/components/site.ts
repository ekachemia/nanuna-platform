/** Small shared helpers for the site components. */

/** "+995 595 05 56 56" → "tel:+995595055656" */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/\s/g, "")}`;
}

/** Instagram profile (the handle text comes from `landing.c.ig`). */
export const INSTAGRAM_URL = "https://www.instagram.com/nanuna.tbilisi/";

/**
 * Link to a home-page section. On the home page it is a plain "#salon";
 * on other pages (e.g. /book) it goes back to the home page: "/#salon".
 */
export function sectionHref(id: string, onHome: boolean): string {
  return onHome ? `#${id}` : `/#${id}`;
}
