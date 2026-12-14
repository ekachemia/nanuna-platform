"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Arrow } from "./icons";

/**
 * The site's one button. Every button and button-like link uses it.
 *
 * Variants
 * - "main":      solid teal. Booking actions only; one per section.
 * - "secondary": teal outline; fills teal on hover. Less important actions.
 * - "link":      no box; underlined teal text followed by an arrow. Least important.
 * - "on-color":  ivory fill for mushroom / teal backgrounds.
 *
 * Sizes: "normal" (48px tall) and "small" (44px, header).
 * Arrow: "forward" (→, after the text; the default for "link"), "back"
 * (←, before the text) or none. On hover the arrow slides 4px in its direction.
 * Styles live in app/globals.css under "Button".
 */
export type ButtonVariant = "main" | "secondary" | "link" | "on-color";
export type ButtonSize = "normal" | "small";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  main: "b-main",
  secondary: "b-sec",
  link: "b-link",
  "on-color": "b-on",
};

export function Button({
  variant = "main",
  size = "normal",
  arrow,
  href,
  onClick,
  className,
  children,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  arrow?: "forward" | "back";
  /** Internal paths ("/book") use Next's Link; tel:/external use <a>; none renders a <button>. */
  href?: string;
  onClick?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const dir = arrow ?? (variant === "link" ? "forward" : undefined);
  const cls = ["b", VARIANT_CLASS[variant], size === "small" ? "b-sm" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  const content = (
    <>
      {dir === "back" && <Arrow className="b-arr back" />}
      <span>{children}</span>
      {dir === "forward" && <Arrow className="b-arr" />}
    </>
  );

  if (!href) {
    return (
      <button type="button" className={cls} onClick={onClick}>
        {content}
      </button>
    );
  }
  if (href.startsWith("/")) {
    return (
      <Link className={cls} href={href} onClick={onClick}>
        {content}
      </Link>
    );
  }
  return (
    <a className={cls} href={href} onClick={onClick}>
      {content}
    </a>
  );
}
