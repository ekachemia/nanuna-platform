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
  /** Hero collage: four arched photos, no labels (owner photos, Dec 15).
   *  Order on the page: 1 left (tall), 2 top middle, 3 bottom middle, 4 right (tall). */
  hero1: { src: "/hero/salon-chair.jpg", alt: "landing.salon.imgAlt", position: "35% 55%" },
  hero2: { src: "/hero/kids-kitchen.jpg", alt: "landing.care.imgAlt", position: "55% 50%" },
  hero3: { src: "/hero/manicure-desk.jpg", alt: "landing.salon.imgAlt", position: "45% 65%" },
  hero4: { src: "/hero/hair-styling.jpg", alt: "landing.salon.imgAlt", position: "22% 50%" },
  /** "What we offer" photo (hangs from the brown band): salon chair and mirror. */
  offer: { src: "/hero/salon-chair.jpg", alt: "landing.salon.imgAlt", position: "45% 55%" },
  /** Salon section photo (arched, in the mushroom block): the pedicure lounge. */
  salon: { src: "/photos/pedicure-lounge.jpg", alt: "landing.salon.imgAlt", position: "50% 55%" },
  /** Nail printer section: O’2NAILS printer, phone app and a printed nail (owner
   *  image, headline cropped off). A product shot on white: shown whole. */
  printer: { src: "/photos/nail-printer.jpg", alt: "landing.printer.imgAlt", fit: "contain" },
  /** Childcare section photo (arched on desktop/tablet): kids' room. Owner photo, Dec 15. */
  care: { src: "/photos/kids-play.jpg", alt: "landing.care.imgAlt", position: "30% 32%" },
  /** Café section photo: the rooftop terrace at sunset, view over Tbilisi.
   *  Owner photo, Dec 15. Crop keeps the table, chairs and the mountain line. */
  cafe: { src: "/photos/terrace-view.jpg", alt: "landing.bar.imgAlt", position: "50% 62%" },
  /** Shop section photo: the Aura shop shelves. Owner photo, Dec 15. Fills the frame. */
  shop: { src: "/photos/aura-shop.jpg", alt: "landing.shop.imgAlt", position: "50% 42%" },
  /** Booking page photo (arched): the pedicure lounge. */
  booking: { src: "/photos/pedicure-lounge.jpg", alt: "landing.salon.imgAlt", position: "50% 50%" },
} satisfies Record<string, ImageSlot>;

