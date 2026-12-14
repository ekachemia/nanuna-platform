"use client";

import Image from "next/image";
import type { ImageSlot } from "../../lib/home-images";
import { useT } from "../../lib/i18n/locale-context";

/**
 * An image frame. The frame owns the shape (aspect ratio, arch); the photo fills
 * it with object-fit, so swapping a photo never changes the layout.
 * `data-picture-slot` is the hook the design CSS uses to change ratios per breakpoint.
 */
export function Picture({
  image,
  ratio,
  arch = false,
  pad,
  sizes,
  priority = false,
}: {
  image: ImageSlot;
  /** CSS aspect-ratio, e.g. "4 / 5". Omit to fill the parent's height. */
  ratio?: string;
  arch?: boolean;
  /** Inner padding, used for illustrations shown whole on the tint background. */
  pad?: number;
  sizes: string;
  priority?: boolean;
}) {
  const t = useT();
  return (
    <div
      data-picture-slot=""
      className={arch ? "arch" : undefined}
      style={{ aspectRatio: ratio, padding: pad }}
    >
      <div className="pic-in">
        <Image
          src={image.src}
          alt={t(image.alt)}
          fill
          sizes={sizes}
          priority={priority}
          // Load every photo with the page (not when scrolled to), so photos
          // never pop in while scrolling. The page has only a handful.
          loading={priority ? undefined : "eager"}
          style={{ objectFit: image.fit ?? "cover", objectPosition: image.position ?? "50% 50%" }}
        />
      </div>
    </div>
  );
}
