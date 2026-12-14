import type { MessageKey } from "./i18n";

/**
 * Every image on the site, in ONE place (design spec, section 7).
 *
 * Each entry names the SLOT it fills, not the photo in it. When the new
 * photography arrives, change `src` here (or replace the file in /public with
 * the same name) and adjust `position` if the crop needs it. No component
 * hardcodes an image path.
 *
 * - `position`: CSS object-position, i.e. which part of the photo stays in frame.
 * - `fit: "contain"`: for illustrations (shop) shown whole on the tint background.
 * - `alt`: the translation key used as alt text.
 */
export type ImageSlot = {
  src: string;
  alt: MessageKey;
  position?: string;
  fit?: "cover" | "contain";
};

export const images = {
  /** Hero collage, "Salon" tile (arched). */
  heroSalon: { src: "/spa-brunch.jpg", alt: "landing.hero.imgAlt", position: "50% 35%" },
  /** Hero collage, "Kids' Space" tile. */
  heroKids: { src: "/childcare.jpg", alt: "landing.care.imgAlt", position: "50% 60%" },
  /** Hero collage, "Terrace Café" tile (keep the woman and the cup in frame).
   *  Spec said 60% 40%; moved left to 37% because the desktop tile is very narrow
   *  and the cup (far left of the photo) fell out of frame. */
  heroCafe: { src: "/cafe-terrace.jpg", alt: "landing.bar.imgAlt", position: "37% 40%" },
  /** Hero collage, "Shop" tile. The spec had the handmade illustration here;
   *  replaced (owner's request) with the salon interior photo until a real
   *  shop photo exists. */
  heroShop: { src: "/hero.jpg", alt: "landing.salon.imgAlt", position: "50% 45%" },
  /** Salon section photo. */
  salon: { src: "/about.jpg", alt: "landing.salon.imgAlt", position: "55% 30%" },
  /** Childcare section photo (arched). */
  care: { src: "/childcare.jpg", alt: "landing.care.imgAlt", position: "50% 40%" },
  /** Café section photo. Spec said 60% 40%; moved to 65% vertically so the 3:2
   *  phone crop keeps the cup and saucer (the 4:3 desktop crop is unaffected). */
  cafe: { src: "/cafe-terrace.jpg", alt: "landing.bar.imgAlt", position: "60% 65%" },
  /** Shop section image: an illustration, shown whole. */
  shop: { src: "/shop/handmade.png", alt: "landing.shop.imgAlt", fit: "contain" },
  /** Booking page photo (arched). */
  booking: { src: "/about.jpg", alt: "landing.salon.imgAlt", position: "55% 30%" },
} satisfies Record<string, ImageSlot>;
